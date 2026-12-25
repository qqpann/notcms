/// A page of a database.
///
/// [properties] is [NotCMSProperties] for `client.database(id)`, or the
/// generated properties class for a database of the generated client.
class NotCMSPage<P> {
  const NotCMSPage({
    required this.id,
    required this.title,
    required this.properties,
    required this.content,
  });

  /// Decode a page from the API's JSON.
  factory NotCMSPage.fromJson(
    Map<String, Object?> json,
    P Function(Map<String, Object?> properties) propertiesFromJson,
  ) {
    final id = json['id'];
    if (id is! String) {
      throw const FormatException('A page has no string "id".');
    }
    final title = json['title'];
    final properties = json['properties'];
    final content = json['content'];
    return NotCMSPage(
      id: id,
      title: title is String ? title : '',
      properties: propertiesFromJson(
        properties is Map ? properties.cast<String, Object?>() : const {},
      ),
      content: content is String ? content : null,
    );
  }

  /// The Notion page ID.
  final String id;

  final String title;

  final P properties;

  /// The page body as Markdown. `get` and `getFirst` return it, and `list`
  /// returns it with `includeContent: true`. Null when it was not requested or
  /// the body has not been synchronized yet.
  ///
  /// The Markdown is what was written in Notion, including raw HTML and any
  /// URL. Sanitize it if you render it as HTML.
  final String? content;
}

/// The properties of a page, keyed by the Notion property name.
///
/// The typed readers return null when the property is missing, empty, or has
/// another type, so they never throw.
class NotCMSProperties {
  const NotCMSProperties(this._values);

  final Map<String, Object?> _values;

  /// The value as the API returned it: a bool, num, String, list of strings,
  /// or null.
  Object? operator [](String name) => _values[name];

  /// The property names.
  Iterable<String> get names => _values.keys;

  /// For title, rich_text, select, status, url, email, phone_number,
  /// unique_id, created_by, last_edited_by and the date types.
  String? string(String name) {
    final value = _values[name];
    return value is String ? value : null;
  }

  /// For checkbox.
  bool? boolean(String name) {
    final value = _values[name];
    return value is bool ? value : null;
  }

  /// For number.
  num? number(String name) {
    final value = _values[name];
    return value is num ? value : null;
  }

  /// For multi_select, files, people and relation.
  List<String>? stringList(String name) {
    final value = _values[name];
    return value is List ? value.whereType<String>().toList() : null;
  }

  /// For date, created_time and last_edited_time. Null when the value is not
  /// a date [DateTime.tryParse] can read, such as a date range.
  DateTime? dateTime(String name) {
    final value = _values[name];
    return value is String ? DateTime.tryParse(value) : null;
  }

  /// A copy of the values.
  Map<String, Object?> toJson() => Map.of(_values);

  @override
  String toString() => 'NotCMSProperties($_values)';
}
