/** Extract scripts from the trusted template before substituting quiz content.
 * The same split is used by the build and by the srcdoc renderer. */
export function splitTemplateScripts(template: string) {
  const scripts: string[] = [];
  const html = template.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
    (tag, attributes: string, source: string) => {
      if (/\btype\s*=\s*["']application\/json["']/i.test(attributes)) return tag;
      if (!/\bsrc\s*=/i.test(attributes) && source.trim()) scripts.push(source);
      return '';
    });
  return { html, scripts };
}
