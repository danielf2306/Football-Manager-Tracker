/** Vite's `?raw` import: the file's text, bundled (e.g. the facepack
 *  upload script the Settings screen hands out). */
declare module '*?raw' {
  const text: string;
  export default text;
}
