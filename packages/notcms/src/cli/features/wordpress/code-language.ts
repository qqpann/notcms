/** Languages that the Notion API accepts for code blocks. */
const LANGUAGES = new Set(
  "abap,abc,agda,arduino,assembly,bash,basic,bnf,c,c#,c++,clojure,coffeescript,coq,css,dart,dhall,diff,docker,ebnf,elixir,elm,erlang,f#,flow,fortran,gherkin,glsl,go,graphql,groovy,haskell,hcl,html,idris,java,javascript,json,julia,kotlin,latex,less,lisp,livescript,lua,makefile,markdown,markup,matlab,mathematica,mermaid,nix,objective-c,ocaml,pascal,perl,php,powershell,prolog,protobuf,purescript,python,r,racket,reason,ruby,rust,sass,scala,scheme,scss,shell,smalltalk,solidity,sql,swift,toml,typescript,vb.net,verilog,vhdl,webassembly,xml,yaml".split(
    ","
  )
);

const ALIASES: Record<string, string> = {
  cpp: "c++",
  cs: "c#",
  csharp: "c#",
  dockerfile: "docker",
  golang: "go",
  js: "javascript",
  jsx: "javascript",
  md: "markdown",
  objc: "objective-c",
  py: "python",
  rb: "ruby",
  rs: "rust",
  sh: "shell",
  ts: "typescript",
  tsx: "typescript",
  yml: "yaml",
  zsh: "shell",
};

/** Find the language in classes such as `language-js` or `brush: php`. */
export function toCodeLanguage(classes: string): string {
  const name = classes
    .match(/(?:\blang(?:uage)?-|\bbrush:\s*)([\w#+.-]+)/i)?.[1]
    .toLowerCase();
  if (!name) return "plain text";
  const language = ALIASES[name] ?? name;
  return LANGUAGES.has(language) ? language : "plain text";
}
