import 'dart:async';
import 'dart:convert';
import 'dart:io';

/// Only refresh signals cross Supabase. Medical data stays in the portal API.
class RealtimeNotifications {
  WebSocket? _socket;
  Timer? _heartbeat, _renewal, _retry, _poll;
  int _generation = 0, _ref = 0;

  void start(Future<dynamic> Function() session, void Function() refresh) {
    stop();
    final generation = _generation;
    _poll = Timer.periodic(const Duration(seconds: 30), (_) {
      if (generation == _generation) refresh();
    });
    Future<void> connect() async {
      if (generation != _generation) return;
      _close();
      try {
        final config = await session();
        if (generation != _generation ||
            config is! Map ||
            config['enabled'] != true)
          return;
        final origin = Uri.parse(config['url'] as String);
        if (origin.scheme != 'https' ||
            !RegExp(r'^[a-z0-9-]+\.supabase\.co$').hasMatch(origin.host) ||
            origin.hasPort ||
            origin.userInfo.isNotEmpty)
          return;
        final endpoint = origin.replace(
          scheme: 'wss',
          path: '/realtime/v1/websocket',
          queryParameters: {
            'apikey': config['publishableKey'] as String,
            'vsn': '1.0.0',
          },
        );
        final socket = await WebSocket.connect(endpoint.toString())
            .timeout(const Duration(seconds: 10));
        if (generation != _generation) {
          await socket.close();
          return;
        }
        _socket = socket;
        final topic = 'realtime:${config['topic']}';
        void send(String topic, String event, Map<String, dynamic> payload) {
          if (identical(_socket, socket) &&
              socket.readyState == WebSocket.open) {
            socket.add(
              jsonEncode({
                'topic': topic,
                'event': event,
                'payload': payload,
                'ref': '${++_ref}',
              }),
            );
          }
        }

        socket.listen(
          (data) {
            if (generation != _generation || !identical(_socket, socket))
              return;
            try {
              final message = jsonDecode(data as String);
              if (message['topic'] == topic &&
                  message['event'] == 'broadcast' &&
                  message['payload']?['event'] == 'refresh')
                refresh();
              if (message['topic'] == topic &&
                  message['event'] == 'phx_reply' &&
                  message['payload']?['status'] == 'ok')
                refresh();
            } catch (_) {
              /* Ignore malformed signals. */
            }
          },
          onDone: () {
            if (generation == _generation && identical(_socket, socket)) {
              _retry = Timer(
                const Duration(seconds: 10),
                () => unawaited(connect()),
              );
            }
          },
          onError: (_) {
            unawaited(socket.close());
          },
        );
        send(topic, 'phx_join', {
          'config': {
            'private': true,
            'broadcast': {'ack': false, 'self': false},
          },
          'access_token': config['token'],
        });
        _heartbeat = Timer.periodic(
          const Duration(seconds: 25),
          (_) => send('phoenix', 'heartbeat', {}),
        );
        _renewal = Timer(
          Duration(seconds: (config['expiresIn'] as int) - 30),
          () => unawaited(connect()),
        );
      } catch (_) {
        if (generation == _generation)
          _retry = Timer(
            const Duration(seconds: 30),
            () => unawaited(connect()),
          );
      }
    }

    unawaited(connect());
  }

  void _close() {
    _heartbeat?.cancel();
    _renewal?.cancel();
    _retry?.cancel();
    final socket = _socket;
    _socket = null;
    if (socket != null) unawaited(socket.close());
  }

  void stop() {
    _generation++;
    _poll?.cancel();
    _poll = null;
    _close();
  }
}
