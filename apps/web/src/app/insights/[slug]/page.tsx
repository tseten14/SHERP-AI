import Link from "next/link";
import { notFound } from "next/navigation";
import { insights } from "@/lib/insights";
import { pageMetadata } from "@/lib/site";

type Props = { params: Promise<{ slug: string }> };
export const dynamicParams = false;
export function generateStaticParams() {
  return insights.map(({ slug }) => ({ slug }));
}

async function getPost({ params }: Props) {
  const { slug } = await params;
  const post = insights.find((item) => item.slug === slug);
  if (!post) notFound();
  return post;
}

export async function generateMetadata(props: Props) {
  const post = await getPost(props);
  return pageMetadata(`/insights/${post.slug}`, post.title, post.summary);
}

export default async function PostPage(props: Props) {
  const post = await getPost(props);
  return (
    <article className="page wrap article-page">
      <Link className="text-link" href="/insights">
        All insights
      </Link>
      <p className="eyebrow">
        <time dateTime={post.date}>{post.date}</time>
      </p>
      <h1>{post.title}</h1>
      <p className="page-lede">{post.summary}</p>
      <div className="method-list">
        {post.sections.map(([heading, body]) => (
          <section key={heading}>
            <h2>{heading}</h2>
            <p>{body}</p>
          </section>
        ))}
      </div>
      <aside className="source-panel">
        <h2>Source</h2>
        <a href={post.source.href}>{post.source.title}</a>
      </aside>
    </article>
  );
}
