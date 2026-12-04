export function isTemplateAssetSegment(segment: string) {
  return !!segment
    && !/[<>:"/\\|?*\u0000-\u001f]|[. ]$/.test(segment)
    && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(segment);
}
