/// The property types this version reads, matching `PROPERTY_TYPES` in the
/// TypeScript SDK.
const propertyTypes = {
  'checkbox',
  'number',
  'select',
  'title',
  'url',
  'created_by',
  'last_edited_by',
  'email',
  'phone_number',
  'rich_text',
  'status',
  'unique_id',
  'formula',
  'date',
  'created_time',
  'last_edited_time',
  'rollup',
  'multi_select',
  'files',
  'people',
  'relation',
};

/// Notion property types that NotCMS lists in the schema but does not deliver
/// values for. Updating this package does not add them.
const undeliveredPropertyTypes = {'button', 'place', 'verification'};

class DatabaseSchema {
  const DatabaseSchema({
    required this.name,
    required this.id,
    required this.properties,
    required this.options,
  });

  final String name;
  final String id;

  /// Property name to property type, in the API's order.
  final Map<String, String> properties;

  /// Option names of select, status and multi_select properties.
  final Map<String, List<String>> options;
}

/// A property left out of the generated code because this version does not
/// read its type.
class UnsupportedProperty {
  const UnsupportedProperty(this.database, this.property, this.type);

  final String database;
  final String property;
  final String type;

  /// True when no version can read the type yet; false when a newer version
  /// of this package may.
  bool get undelivered => undeliveredPropertyTypes.contains(type);
}

class WorkspaceSchema {
  const WorkspaceSchema(this.databases, this.unsupportedProperties);

  final List<DatabaseSchema> databases;
  final List<UnsupportedProperty> unsupportedProperties;
}

/// Read the body of `GET /ws/:id/schema?include=options`.
///
/// Properties of an unknown type are moved to
/// [WorkspaceSchema.unsupportedProperties], so one new Notion property type
/// does not reject the whole schema. Throws a [FormatException] for anything
/// else this version does not understand.
WorkspaceSchema parseSchemaResponse(Object? json) {
  Never invalid(String detail) =>
      throw FormatException('Invalid schema payload: $detail');

  if (json is! Map) invalid('expected an object');
  final schema = json['schema'];
  if (schema is! Map) invalid('"schema" is not an object');

  final databases = <DatabaseSchema>[];
  final unsupported = <UnsupportedProperty>[];
  for (final MapEntry(key: name, value: entry) in schema.entries) {
    if (name is! String || entry is! Map) invalid('database $name');
    final id = entry['id'];
    final rawProperties = entry['properties'];
    final rawOptions = entry['options'];
    if (id is! String) invalid('"$name" has no string id');
    if (rawProperties is! Map) invalid('"$name" has no properties');
    if (rawOptions != null && rawOptions is! Map) {
      invalid('"$name" options is not an object');
    }

    final properties = <String, String>{};
    for (final MapEntry(key: property, value: type) in rawProperties.entries) {
      if (property is! String || type is! String) {
        invalid('"$name" property $property');
      }
      if (propertyTypes.contains(type)) {
        properties[property] = type;
      } else {
        unsupported.add(UnsupportedProperty(name, property, type));
      }
    }

    final options = <String, List<String>>{};
    if (rawOptions is Map) {
      for (final MapEntry(key: property, value: names) in rawOptions.entries) {
        if (names is! List || names.any((option) => option is! String)) {
          invalid('"$name" options of $property');
        }
        if (properties.containsKey(property)) {
          options[property as String] = names.cast<String>();
        }
      }
    }
    databases.add(
      DatabaseSchema(
        name: name,
        id: id,
        properties: properties,
        options: options,
      ),
    );
  }
  return WorkspaceSchema(databases, unsupported);
}
