import type { NextRequest } from "next/server";
import { robots, sitemap } from "@/modules/affiliate/build/seo";
import { getBrand, getImage, getPages, getSite, isPreview } from "@/modules/affiliate/site/public-site";

/** The files of a brand's site that are not pages (AW-12, AW-15). Only a live site, or a member's preview, has any. */
type HostParams = { params: Promise<{ host: string }> };
const missing = () => new Response("Not found.", { status: 404, headers: { "X-Robots-Tag": "noindex" } });

export async function sitemapFile(_: NextRequest, { params }: HostParams) {
  const host = decodeURIComponent((await params).host);
  if (!(await getBrand(host))) return missing();
  const [pages, site] = await Promise.all([getPages(host), getSite(host)]);
  return new Response(sitemap(site.main_host ?? host, pages), { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}

export async function robotsFile(_: NextRequest, { params }: HostParams) {
  const host = decodeURIComponent((await params).host);
  if (!(await getBrand(host))) return missing();
  return new Response(robots((await getSite(host)).main_host ?? host), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

export async function mediaFile(_: NextRequest, { params }: { params: Promise<{ host: string; id: string }> }) {
  const { host, id } = await params;
  const image = /^[0-9a-f-]{36}$/.test(id) ? await getImage(decodeURIComponent(host), id) : null;
  if (!image) return missing();
  return new Response(new Uint8Array(Buffer.from(image.data, "base64")), {
    headers: { "Content-Type": image.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": (await isPreview()) ? "private, no-store" : "public, max-age=86400" },
  });
}
