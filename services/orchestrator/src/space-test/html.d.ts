/** Wrangler bundles an .html import as its text. */
declare module "*.html" {
  const text: string;
  export default text;
}
