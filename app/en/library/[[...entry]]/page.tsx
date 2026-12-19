import { notFound } from "next/navigation";
import { services } from "../../../../lib/system.mjs";
import { Header } from "../../../client";
export const dynamic = "force-dynamic";
type Props = { params: Promise<{ entry?: string[] }> };
async function article(entry: string[]) {
  const post = await services().db.blogPost.findFirst({
    where: { slug: entry.join("/"), published: true },
  });
  if (!post) notFound();
  return post;
}
export async function generateMetadata({ params }: Props) {
  const { entry } = await params;
  return {
    title: (entry ? (await article(entry)).title : "Library") + " | Clipnest",
  };
}
export default async function Page({ params }: Props) {
  const { entry } = await params,
    post = entry ? await article(entry) : null;
  const posts = entry
    ? []
    : await services().db.blogPost.findMany({
        where: { published: true },
        orderBy: { created: "desc" },
        take: 50,
      });
  return (
    <>
      <Header lang="en" slug="" />
      <main className="wrap inner">
        <a href="/en/library">Clipnest library</a>
        <h1>{post?.title || "Published guides"}</h1>
        {post ? (
          <>
            <small>
              Clipnest editorial team ·{" "}
              {post.created.toISOString().slice(0, 10)}
            </small>
            <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {post.body}
            </p>
          </>
        ) : (
          posts.map((p: any) => (
            <p key={p.id}>
              <a href={"/en/library/" + p.slug}>{p.title}</a>
            </p>
          ))
        )}
      </main>
    </>
  );
}
