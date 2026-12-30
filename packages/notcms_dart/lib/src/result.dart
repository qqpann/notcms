import 'package:http/http.dart' as http;

/// The error of a failed NotCMS request.
class NotCMSException implements Exception {
  NotCMSException(this.message, {this.statusCode, this.body, this.cause});

  /// What failed, including the HTTP status and response body when present.
  final String message;

  /// The HTTP status, or null when no response arrived.
  final int? statusCode;

  /// The response body of an error response.
  final String? body;

  /// The underlying error, such as a network or JSON decoding error.
  final Object? cause;

  @override
  String toString() => 'NotCMSException: $message';
}

/// The outcome of a query: [NotCMSSuccess] with the data, or [NotCMSFailure]
/// with the error. Queries do not throw for network, HTTP or decoding errors.
///
/// ```dart
/// final result = await nc.blog.list();
/// switch (result) {
///   case NotCMSSuccess(:final data):
///     print(data.length);
///   case NotCMSFailure(:final error, :final statusCode):
///     print('$statusCode $error');
/// }
/// ```
sealed class NotCMSResult<T> {
  const NotCMSResult();

  /// The HTTP response, or null when the request did not reach the API.
  http.Response? get response;

  /// The error, or null on success.
  NotCMSException? get error;

  /// The data on success, or null on failure. For `getFirst`, null is also a
  /// successful "no page matched"; check [isSuccess] or [error] to tell them
  /// apart.
  T? get dataOrNull;

  /// The data on success. Throws the [NotCMSException] on failure.
  T get dataOrThrow;

  bool get isSuccess => error == null;
}

final class NotCMSSuccess<T> extends NotCMSResult<T> {
  const NotCMSSuccess(this.data, this.response);

  final T data;

  @override
  final http.Response response;

  @override
  NotCMSException? get error => null;

  @override
  T? get dataOrNull => data;

  @override
  T get dataOrThrow => data;
}

final class NotCMSFailure<T> extends NotCMSResult<T> {
  const NotCMSFailure(this.error, this.response);

  @override
  final NotCMSException error;

  @override
  final http.Response? response;

  /// The HTTP status, or null when no response arrived.
  int? get statusCode => response?.statusCode;

  /// How long the API asks to wait before retrying, from the `Retry-After`
  /// header of a 429 or 503 response. Null when the header is absent.
  Duration? get retryAfter {
    final seconds = int.tryParse(response?.headers['retry-after'] ?? '');
    return seconds == null ? null : Duration(seconds: seconds);
  }

  @override
  T? get dataOrNull => null;

  @override
  T get dataOrThrow => throw error;
}
