import { isHttps } from "@/modules/affiliate/research/table";
import type { FormLike } from "@/modules/affiliate/research/forms";

/** A picture as the browser sends it (AW-15): made smaller there, checked again here. */
export interface PictureInput {
  mime: string;
  data: string;
  width: number;
  height: number;
  alt: string;
  rights: "own" | "licensed";
  credit: string | null;
  source_url: string | null;
}
export const MAX_PICTURE_CHARS = 700_000;

/** What the bytes really are, whatever the request says. SVG and anything else is refused. */
export function pictureType(base64: string): string | undefined {
  const start = Buffer.from(base64.slice(0, 32), "base64");
  if (start.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (start.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (start.subarray(0, 4).toString("latin1") === "RIFF" && start.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return undefined;
}

/** The picture, why it cannot be used, or null when none was chosen. */
export function readPicture(form: FormLike): PictureInput | string | null {
  const field = (name: string) => String(form.get(name) ?? "").trim();
  const data = field("picture_data");
  if (!data) return null;
  if (data.length > MAX_PICTURE_CHARS || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return "The picture is too large or could not be read. Try a smaller one.";
  const mime = pictureType(data);
  if (!mime) return "Use a JPEG, PNG or WebP picture.";
  const [width, height] = [Number(field("picture_width")), Number(field("picture_height"))];
  if (![width, height].every((size) => Number.isInteger(size) && size > 0 && size <= 4000)) return "The picture could not be read. Choose it again.";
  const alt = field("picture_alt").slice(0, 200);
  if (alt.length < 5) return "Describe the picture in a few words, for readers who cannot see it.";
  const rights = field("picture_rights");
  if (rights !== "own" && rights !== "licensed") return "Say whether the picture is your own or licensed.";
  const credit = field("picture_credit").slice(0, 200) || null;
  const source = field("picture_source") || null;
  if (source && !isHttps(source)) return "The licence page must start with https://";
  if (rights === "licensed" && (!credit || !source)) return "A licensed picture needs its credit line and the page that shows the licence.";
  return { mime, data, width, height, alt, rights, credit, source_url: source };
}
