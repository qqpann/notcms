import { expectTypeOf } from "vitest";
import { Client } from "../src/client";
import type { ListOptions, ListPagesOptions, Schema } from "../src/index";

const schema = {
  blog: {
    id: "blog",
    properties: {
      title: "title",
      published: "checkbox",
      count: "number",
      language: "select",
      tags: "multi_select",
      released: "date",
      writers: "relation",
      score: "formula",
      total: "rollup",
    },
  },
} as const satisfies Schema;

describe("list query types", () => {
  it("infers operands from property types and preserves page inference", () => {
    const options: ListOptions<typeof schema.blog> = {
      where: {
        id: { in: ["p1", "p2"] as const },
        published: true,
        language: { not_equals: "en" },
        count: 0,
        tags: { contains: "ai" },
        released: { before: new Date("2026-10-11") },
        writers: { is_empty: true },
        score: 98,
      },
      sort: { released: "desc" },
    };
    expect(options.where?.published).toBe(true);
    const client = new Client({
      schema,
      secretKey: "test",
      workspaceId: "test",
    });
    expectTypeOf<
      typeof client.query.blog.$inferPage.properties.published
    >().toEqualTypeOf<boolean | null>();
    expectTypeOf<
      typeof client.query.blog.$inferPage.properties.score
    >().toEqualTypeOf<string | number | boolean | null>();
    expectTypeOf<
      typeof client.query.blog.$inferPage.properties.total
    >().toEqualTypeOf<string | number | string[] | null>();
    const byBoolean: ListOptions<typeof schema.blog> = {
      where: { score: { equals: true } },
    };
    expect(byBoolean.where?.score).toEqual({ equals: true });
  });
});

// Checked by tsc without making network requests.
async function checkListInclude(client: Client<typeof schema>) {
  const [withContent] = await client.query.blog.list({ include: ["content"] });
  expectTypeOf(withContent!).toEqualTypeOf<
    (typeof client.query.blog.$inferPage)[]
  >();
  const [withoutContent] = await client.query.blog.list();
  expectTypeOf(withoutContent!).toEqualTypeOf<
    typeof client.query.blog.$inferPages
  >();
  // @ts-expect-error pages listed without include have no content
  withoutContent?.[0]?.content;
  // @ts-expect-error unknown include values are rejected
  client.query.blog.list({ include: ["body"] });
}
void checkListInclude;

// Checked by tsc without making network requests.
async function checkPagination(client: Client<typeof schema>) {
  const [listed] = await client.query.blog.list({
    limit: 10,
    batchSize: 5,
    include: ["content"],
  });
  expectTypeOf(listed!).toEqualTypeOf<
    (typeof client.query.blog.$inferPage)[]
  >();
  const [batch] = await client.query.blog.paginate({ limit: 10, cursor: null });
  expectTypeOf(batch!).toEqualTypeOf<{
    pages: typeof client.query.blog.$inferPages;
    nextCursor: string | null;
  }>();
  const [withContent] = await client.query.blog.paginate({
    include: ["content"],
    cursor: batch?.nextCursor,
  });
  expectTypeOf(withContent!.pages).toEqualTypeOf<
    (typeof client.query.blog.$inferPage)[]
  >();
  // @ts-expect-error a cursor needs paginate()
  client.query.blog.list({ cursor: "c1" });
  // @ts-expect-error getFirst always reads one page
  client.query.blog.getFirst({ limit: 2 });
}
void checkPagination;

const relationSchema = {
  blog: {
    id: "blog_id",
    properties: {
      writers: "relation",
      parent: "relation",
      outside: "relation",
      language: "select",
    },
    options: { language: ["en", "ja"] },
    relations: { writers: "people_id", parent: "blog_id" },
  },
  people: { id: "people_id", properties: { name: "title", age: "number" } },
} as const satisfies Schema;

// Checked by tsc without making network requests.
async function checkExpand(client: Client<typeof relationSchema>) {
  const { blog, people } = client.query;
  type Writers = typeof people.$inferPages | null;

  const [posts] = await blog.list({ expand: ["writers"] });
  type Post = NonNullable<typeof posts>[number];
  expectTypeOf<Post["properties"]["writers"]>().toEqualTypeOf<Writers>();
  expectTypeOf<Post["properties"]["parent"]>().toEqualTypeOf<string[] | null>();
  expectTypeOf<Post["properties"]["language"]>().toEqualTypeOf<
    "en" | "ja" | null
  >();
  // @ts-expect-error related pages have no content
  posts?.[0]?.properties.writers?.[0]?.content;

  // The relations of a related page stay IDs, also for the same database.
  const [children] = await blog.list({ expand: ["parent", "writers"] });
  type Child = NonNullable<typeof children>[number]["properties"];
  expectTypeOf<Child["parent"]>().toEqualTypeOf<
    typeof blog.$inferPages | null
  >();
  expectTypeOf<Child["writers"]>().toEqualTypeOf<Writers>();

  const [withContent] = await blog.list({
    include: ["content"],
    expand: ["writers"],
    batchSize: 10,
  });
  expectTypeOf(withContent![0].content).toEqualTypeOf<string>();
  expectTypeOf(withContent![0].properties.writers).toEqualTypeOf<Writers>();
  const [page] = await blog.get("p1", { expand: ["writers"] });
  expectTypeOf(page!.properties.writers).toEqualTypeOf<Writers>();
  const [first] = await blog.getFirst({ expand: ["writers"] });
  expectTypeOf(first!.properties.writers).toEqualTypeOf<Writers>();
  const [batch] = await blog.paginate({ expand: ["writers"] });
  expectTypeOf(batch!.pages[0].properties.writers).toEqualTypeOf<Writers>();

  // The people database was removed from this schema, but not the relation.
  const { blog: blogOnly } = null! as Client<
    Pick<typeof relationSchema, "blog">
  >["query"];
  const [untyped] = await blogOnly.list({ expand: ["writers"] });
  const writer = untyped![0].properties.writers![0];
  expectTypeOf(writer.title).toEqualTypeOf<string>();
  expectTypeOf(writer.properties.name).toEqualTypeOf<
    string | number | boolean | string[] | null
  >();

  // Without expand, the types are the same as before.
  const [plain] = await blog.list();
  expectTypeOf(plain!).toEqualTypeOf<typeof blog.$inferPages>();
  const [plainPage] = await blog.get("p1");
  expectTypeOf(plainPage!).toEqualTypeOf<typeof blog.$inferPage>();
  const options: ListPagesOptions<typeof relationSchema.blog, []> = {};
  const [fromOptions] = await blog.list(options);
  expectTypeOf(fromOptions!).toEqualTypeOf<typeof blog.$inferPages>();

  // @ts-expect-error the related database is not in the schema
  blog.list({ expand: ["outside"] });
  // @ts-expect-error not a relation
  blog.list({ expand: ["language"] });
  // @ts-expect-error the schema has no relations for this database
  people.get("p1", { expand: ["name"] });
}
void checkExpand;

function checkInvalidQueries(client: Client<typeof schema>) {
  client.query.blog.getFirst({
    where: { published: true },
    sort: { count: "desc" },
  });
  // @ts-expect-error getFirst uses the same typed conditions as list
  client.query.blog.getFirst({ where: { published: "true" } });
  // @ts-expect-error getFirst rejects unknown sort properties
  client.query.blog.getFirst({ sort: { missing: "asc" } });
  client.query.blog.list({ where: { id: { in: ["p1"] as const } } });
  // @ts-expect-error ID values must be strings
  client.query.blog.list({ where: { id: { in: [123] } } });
  // @ts-expect-error unknown property
  client.query.blog.list({ where: { missing: true } });
  // @ts-expect-error checkbox requires a boolean
  client.query.blog.list({ where: { published: "true" } });
  // @ts-expect-error number requires a number
  client.query.blog.list({ where: { count: "0" } });
  // @ts-expect-error dates do not support equals
  client.query.blog.list({ where: { released: { equals: "2026-10-11" } } });
  // @ts-expect-error contains only supports multi_select
  client.query.blog.list({ where: { title: { contains: "hi" } } });
  // @ts-expect-error relation equality is unsupported
  client.query.blog.list({ where: { writers: "page" } });
  // @ts-expect-error one sort key only
  client.query.blog.list({ sort: { count: "asc", released: "desc" } });
  // @ts-expect-error array properties cannot be sorted
  client.query.blog.list({ sort: { tags: "asc" } });
}
void checkInvalidQueries;

function checkIdPropertyQueries(
  client: Client<{
    records: { id: "records"; properties: { id: "title" } };
  }>
) {
  client.query.records.list({ where: { id: "external-id" } });
  client.query.records.list({ where: { id: { equals: "external-id" } } });
  client.query.records.list({ where: { id: { in: ["page-id"] } } });
  client.query.records.list({
    // @ts-expect-error page IDs and property operators cannot be mixed
    where: { id: { in: ["page-id"], equals: "external-id" } },
  });
  client.query.records.list({
    // @ts-expect-error page IDs and empty checks cannot be mixed
    where: { id: { in: ["page-id"], is_empty: true } },
  });
}
void checkIdPropertyQueries;

// Checked by tsc without making network requests.
async function checkGetFirstResult(client: Client<typeof schema>) {
  const [page, error] = await client.query.blog.getFirst();
  if (error) return;
  expectTypeOf(page).toEqualTypeOf<
    typeof client.query.blog.$inferPage | null
  >();
}
void checkGetFirstResult;
