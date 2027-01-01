/** A picture or font as base64 text, put in the bundle by `loaders/base64-source-loader.mjs`. */
declare module "*.bin" {
  const base64: string;
  export default base64;
}
