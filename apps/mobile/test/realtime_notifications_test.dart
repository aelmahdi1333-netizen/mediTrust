import 'package:flutter_test/flutter_test.dart';
import 'package:medical_portal/realtime_notifications.dart';

void main() {
  testWidgets('disabled realtime keeps polling until stopped', (tester) async {
    final realtime = RealtimeNotifications();
    var refreshed = 0;
    realtime.start(() async => {'enabled': false}, () => refreshed++);
    await tester.pump(const Duration(seconds: 30));
    expect(refreshed, 1);
    realtime.stop();
    await tester.pump(const Duration(seconds: 30));
    expect(refreshed, 1);
  });
}
