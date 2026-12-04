class RequestError implements Exception {
  const RequestError(this.status, this.message, {this.code});
  final int status;
  final String message;
  final String? code;

  @override
  String toString() => 'RequestError($status): $message';
}
