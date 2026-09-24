import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { DocsSearch } from "@/components/docs-search";
import { loadDocPage, loadDocsIndex } from "@/lib/docs-index";

/**
 * /docs — renders the repository's docs/*.md at build time.
 *
 * generateStaticParams enumerates every docs page; unknown slugs hit
 * notFound() for a clean 404. The sidebar search + page list is a client
 * island; the page content itself is fully static HTML.
 */

export function generateStaticParams(): { slug: string[] }[] {
  const { entries } = loadDocsIndex();
  // Each entry's url maps back to slug segments; the index page is [].
  return entries.map((entry) => {
    const withoutPrefix = entry.url === "/docs" ? "" : entry.url.replace(/^\/docs\//, "");
    return { slug: withoutPrefix === "" ? [] : withoutPrefix.split("/") };
  });
}

type DocsPageProps = {
  params: Promise<{ slug?: string[] }>;
};

export async function generateMetadata({ params }: DocsPageProps): Promise<Metadata> {
  const { slug } = await params;
  const page = loadDocPage(slug ?? []);
  return { title: page ? page.title : "Docs" };
}

export default async function DocsPage({ params }: DocsPageProps) {
  const { slug } = await params;
  const page = loadDocPage(slug ?? []);
  if (!page) notFound();

  const { entries } = loadDocsIndex();

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-6 py-10 md:flex-row">
      <aside className="md:w-64 md:shrink-0">
        <DocsSearch entries={entries} />
      </aside>
      <main className="min-w-0 flex-1">
        <article className="docs-prose" dangerouslySetInnerHTML={{ __html: page.html }} />
      </main>
    </div>
  );
}
