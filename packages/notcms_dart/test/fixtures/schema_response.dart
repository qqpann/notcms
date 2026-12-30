/// A schema response that exercises naming: plain names, spaces, reserved
/// words, duplicates, leading digits, non-ASCII names, quotes, and a property
/// type this version does not know.
const schemaResponse = <String, Object?>{
  'onboardingDatabaseName': 'blog',
  'schema': {
    'blog': {
      'id': 'nids_blog',
      'properties': {
        'title': 'title',
        'Published': 'checkbox',
        'released_at': 'date',
        'Tags': 'multi_select',
        'language': 'select',
        'views': 'number',
        'score': 'formula',
        'totals': 'rollup',
        'writers': 'relation',
        'class': 'rich_text',
        'raw': 'rich_text',
        'Released At': 'created_time',
        '2nd author': 'people',
        'タイトル': 'rich_text',
        r"it's $5": 'url',
        'location': 'place',
        'future': 'some_new_type',
      },
      'options': {
        'Tags': ['news', 'リリース'],
        'language': ['ja', 'en'],
        'location': <String>[],
      },
    },
    'Blog': {
      'id': 'nids_blog_2',
      'properties': {'Name': 'title'},
    },
    'ブログ': {
      'id': "nids_'quoted'",
      'properties': {'Name': 'title'},
    },
  },
};
