/**
 * XMP sidecar (.xmp) read/write for photo metadata (#131).
 *
 * Writes a minimal Dublin Core + XMP Basic + Lightroom-compatible XML file
 * carrying rating, flag and label — the same fields Lightroom writes in its
 * own sidecars, so files round-trip correctly.
 *
 * Deliberately does not encode edit params: the full edit state lives in
 * IndexedDB and is richer than what XMP can represent losslessly.
 */

export interface XmpMetadata {
  rating?: number;
  flag?: 'pick' | 'reject';
  label?: string;
}

/** Serialises metadata to an XMP sidecar string. */
export function serializeXmp(meta: XmpMetadata, sourceFileName: string): string {
  const rating = meta.rating ?? 0;
  const flagLine = meta.flag ? `    <xmp:Description>Flag:${meta.flag}</xmp:Description>\n` : '';
  const labelLine = meta.label ? `    <xmp:Label>${escXml(meta.label)}</xmp:Label>\n` : '';
  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about="${escXml(sourceFileName)}"
        xmlns:xmp="http://ns.adobe.com/xap/1.0/"
        xmlns:dc="http://purl.org/dc/elements/1.1/">
    <xmp:Rating>${rating}</xmp:Rating>
${flagLine}${labelLine}    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

/** Parses an XMP sidecar XML string into metadata fields. Returns partial result. */
export function parseXmpSidecar(xml: string): XmpMetadata {
  const meta: XmpMetadata = {};
  const ratingMatch = xml.match(/<xmp:Rating>(\d+)<\/xmp:Rating>/);
  if (ratingMatch) meta.rating = Math.min(5, Math.max(0, parseInt(ratingMatch[1]!, 10)));
  const labelMatch = xml.match(/<xmp:Label>([^<]+)<\/xmp:Label>/);
  if (labelMatch) meta.label = labelMatch[1]!.trim();
  const descMatch = xml.match(/<xmp:Description>Flag:(pick|reject)<\/xmp:Description>/);
  if (descMatch) meta.flag = descMatch[1] as 'pick' | 'reject';
  return meta;
}

/** Returns the sidecar filename for a photo: `photo.jpg` → `photo.xmp`. */
export function sidecarFileName(photoName: string): string {
  const dot = photoName.lastIndexOf('.');
  return (dot > 0 ? photoName.slice(0, dot) : photoName) + '.xmp';
}

function escXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
