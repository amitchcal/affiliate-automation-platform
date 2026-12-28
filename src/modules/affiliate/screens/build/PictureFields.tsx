"use client";

import { useState } from "react";

const LONGEST = 1400;
const MAX_CHARS = 520_000;

/** A picture chosen from the computer or phone, made smaller in the browser. Redrawing it also drops the place and camera data inside it. */
export function PictureFields({ required = false }: { required?: boolean }) {
  const [picture, setPicture] = useState<{ data: string; width: number; height: number } | null>(null);
  const [message, setMessage] = useState("");

  async function chosen(file: File | undefined) {
    setPicture(null);
    setMessage("");
    if (!file) return;
    try {
      const bitmap = await createImageBitmap(file);
      let size = Math.min(1, LONGEST / Math.max(bitmap.width, bitmap.height));
      for (let attempt = 0; attempt < 6; attempt++, size *= 0.8) {
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * size));
        canvas.height = Math.max(1, Math.round(bitmap.height * size));
        const pen = canvas.getContext("2d")!;
        pen.fillStyle = "#fff"; // JPEG has no transparency.
        pen.fillRect(0, 0, canvas.width, canvas.height);
        pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
        if (data.length <= MAX_CHARS) {
          setPicture({ data, width: canvas.width, height: canvas.height });
          setMessage(`Ready: ${Math.round((data.length * 3) / 4 / 1024)} KB.`);
          return;
        }
      }
      setMessage("That picture is too detailed to shrink. Choose another.");
    } catch {
      setMessage("That file is not a picture this browser can read.");
    }
  }

  return (
    <fieldset className="wide grid">
      <legend>Picture {required ? "" : <span className="hint">Optional. Your own photograph or screenshot, or one you have a licence for. Never the seller's.</span>}</legend>
      <label>File <input type="file" accept="image/*" onChange={(event) => chosen(event.target.files?.[0])} /></label>
      <label>What it shows <span className="hint">For readers who cannot see it.</span><input type="text" name="picture_alt" maxLength={200} /></label>
      <label>
        Whose is it?
        <select name="picture_rights" defaultValue="own"><option value="own">I made it</option><option value="licensed">I have a licence</option></select>
      </label>
      <label>Credit line <span className="hint">For a licensed picture.</span><input type="text" name="picture_credit" maxLength={200} /></label>
      <label className="wide">Page that shows the licence <span className="hint">For a licensed picture.</span><input type="url" name="picture_source" placeholder="https://" /></label>
      <input type="hidden" name="picture_data" value={picture?.data ?? ""} />
      <input type="hidden" name="picture_width" value={picture?.width ?? ""} />
      <input type="hidden" name="picture_height" value={picture?.height ?? ""} />
      <p className="hint wide" role="status" data-picture={picture ? "ready" : "none"}>{message}</p>
    </fieldset>
  );
}
