const CSS = `
html { scroll-padding-top: 5.5rem; }
.frn-bar {
  container: header / inline-size;
  --bar-height: clamp(4.25rem, 6.3vw, 7.75rem);
}
.frn-bar > nav { min-height: var(--bar-height); }
.frn-bar details:empty { display: none; }
.frn-actions:not(:has(.frn-menu)) { visibility: hidden; }
.frn-bar .frn-popover { padding-top: calc((var(--bar-height) - 2.75rem) / 2 + 0.375rem); }
@media (prefers-reduced-motion: no-preference) {
  .frn-bar details[open] .frn-popover ul {
    animation: frn-enter 160ms ease-out;
  }
  @keyframes frn-enter { from { transform: translateY(-4px); opacity: 0; } }
}
@media (prefers-reduced-motion: reduce) {
  /* Even the global 0.01ms transition can show the old outline for one frame. */
  .mkt-scope :focus-visible { transition-property: none; }
}
.frn-skip:not(:focus) {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.frn-skip:focus {
  position: absolute;
  top: 0.5rem;
  left: 1rem;
  z-index: 50;
  padding: 0.75rem 1rem;
  border-radius: 999px;
  background: var(--fr-olive);
  color: var(--fr-on-olive);
}
.frn-wordmark {
  /* Reserve the width of the Golos wordmark while the local face loads. */
  flex: none;
  inline-size: 3.5em;
  white-space: nowrap;
  font-family: var(--font-line), ui-sans-serif, system-ui, sans-serif;
  font-weight: 600;
  letter-spacing: -.063em;
  margin-left: -.048em;
  color: var(--fr-ink);
  font-size: clamp(min(1.8125rem,8.8vw), 2.54vw, 4.6rem);
  line-height: 1;
}
.frn-wordmark span { color: var(--fr-logo); }
.frn-focus:focus-visible, .frn-sheet button:focus-visible {
  outline: 2px solid var(--fr-olive);
  outline-offset: 3px;
}
.frn-link {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-height: 2.75rem;
  border-radius: 0.5rem;
  font-weight: 550;
  letter-spacing: -0.01em;
  white-space: nowrap;
}
.frn-link:is(:hover, [aria-expanded="true"]), details[open] > .frn-link {
  text-decoration: underline;
  text-underline-offset: 0.32em;
}
.frn-cta {
  align-items: center;
  justify-content: center;
  gap: 1rem;
  min-height: 2.75rem;
  padding: 0.625rem 1.25rem;
  border-radius: 999px;
  background: var(--fr-olive);
  color: var(--fr-on-olive);
  letter-spacing: -.018em;
  font-size: 1em;
  font-weight: 600;
  white-space: nowrap;
}
.frn-cta:hover { background: var(--fr-olive-deep); }
html:has(.frn-sheet[open]) { overflow: hidden; }
.frn-sheet .frn-cta {
  min-height: 3.25rem;
  font-size: 1.0625rem;
  background: var(--fr-brand);
  color: var(--fr-on-brand);
}
:is(.frn-bar, .frn-sheet) summary::-webkit-details-marker { display: none; }
@media (scripting: none) {
  .frn-bar button { display: none; }
}
@media (70rem <= width < 80rem) {
  .frn-bar .frn-link { font-size: 0.9375rem; }
  .frn-bar .frn-cta { gap: 0.625rem; padding-inline: 1rem; }
}
@media (max-width: 40rem) {
  .frn-bar > nav { min-height: 4rem; }
  html { scroll-padding-top: 4rem; }
}

@container header (width < 60rem) {
  .frn-primary {display: none}
}
@container header (width < 46rem) {
  .frn-actions :is(.frn-region, .frn-cta) {display: none}
}
@container header (width < 20rem) {
  .frn-actions > .frn-link {display: none}
  .frn-menu {margin-inline-end:0}
}
.frn-width {
 margin-inline: var(--site-gutter);
 gap: 4.9vw;
 font-size:clamp(1rem,1.185vw,1.85rem);
 font-weight:555;
 letter-spacing:-.022em;
}
.frn-primary {gap:2vw}
.frn-actions {gap:2.32vw}
@media (max-width:365px){ .frn-actions:lang(fr){gap:.65rem;font-size:.95rem} }
@media(prefers-reduced-motion:no-preference){.frn-actions .frn-menu svg path {transition:transform .3s}}
.frn-actions .frn-menu:hover svg path:first-child{transform:translateY(-1.68px)}
.frn-actions .frn-menu:hover svg path:last-child{transform:translateY(1.68px)}
.frn-primary .frn-link {gap:.45em}
.frn-pages{
 background:var(--fr-inverse);
 color:var(--fr-on-inverse);
 padding:.74em;
 max-height:calc(100dvh - var(--bar-height) - 1.5rem);
 border-radius:1.32em;
 box-shadow:0 .78em 2.6em #100f0a22;
 font-size:clamp(1.07rem,1.3vw,2.34rem)
}
.frn-grid{width:min(73vw,58em);grid-template-columns:repeat(3, minmax(0,1fr))}
.frn-pages .frn-page{
 display:flex;
 align-items:flex-start;
 gap:.74em;
 padding:1em .96em;
 min-height:100%;
 border-radius:.72em;
 letter-spacing:-.02em;
 line-height:1.16;
}
.frn-page>span{min-width:0;overflow-wrap:anywhere}
.frn-page strong{display:block;font-weight:545}
.frn-page small{display:block;font-size:.837em;line-height:1.28;letter-spacing:-.008em;font-weight:430;margin-top:.38em;color:var(--fr-on-inverse-70)}
.frn-page>svg{width:1.2em;height:1.2em;flex-shrink:0;color:var(--fr-brand)}
.frn-page:is(:hover,:focus-visible){color:var(--fr-brand);background:color-mix(in srgb,var(--fr-on-inverse) 9%,transparent);outline-color:var(--fr-brand)}
@media(max-width:73rem){.frn-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(prefers-reduced-motion:no-preference){.frn-page {transition:color .15s,background-color .15s}}
html:has(.frn-bar[data-home]) {scroll-padding-top:0}
.frn-bar[data-home]{
 position:absolute;left:0;right:0;background:transparent;
}
.frn-bar[data-home] .frn-cta, .frn-bar:has(~ main :is([data-product],#build)) .frn-cta{display:none}
@media (max-aspect-ratio:1/1){
 .frn-bar[data-home] :is(.frn-region,.frn-primary){display:none}
}
@media (max-width:48rem) {
 .frn-actions { gap:max(1.2rem,4vw) }
 .frn-actions .frn-menu { margin-inline-start:-.25rem }
 .frn-bar .frn-cta { display:none }
}
`;

export function NavCss() {
  return <style>{CSS}</style>;
}
