# VibeCI Plugin Specification

VibeCI supports a simple plug‑in system so third‑party contributors can add custom safety checks, linting rules, or deployment validators.

## Plugin Layout
```
my-vibeci-plugin/
├─ package.json          # npm package for the plugin
├─ src/
│   ├─ index.ts        # entry point, registers checks
│   └─ checks/
│       └─ my‑check.ts # custom check implementation
└─ vibeci-plugin.json   # metadata consumed by VibeCI core
```

## `vibeci-plugin.json` schema
```json
{
  "name": "my‑vibeci‑plugin",
  "version": "0.1.0",
  "description": "Add custom safety check for …",
  "main": "dist/index.js",
  "hooks": {
    "preflight": "myCheck",   // optional hook names
    "verify": "myVerify"
  }
}
```

## Registering a plugin
VibeCI looks for plugins in two places:
1. **Local `plugins/` directory** – any folder containing a `vibeci-plugin.json` will be loaded automatically.
2. **npm‑installed packages** – if a dependency's `package.json` contains a `vibeciPlugin` field, VibeCI will require it.

### Example registration (local)
```bash
mkdir -p plugins/my‑vibeci‑plugin
cp -r my‑vibeci‑plugin/* plugins/my‑vibeci‑plugin/
# VibeCI will load it on next run
```

### Example registration (npm)
Add to your project's `package.json`:
```json
"dependencies": {
  "my‑vibeci‑plugin": "^1.0.0"
},
"vibeciPlugin": "my‑vibeci‑plugin"
```

## Hook API
Each hook receives the same **Context** object:
```ts
interface Context {
  cwd: string;               // repository root
  git: SimpleGit;            // simple‑git instance
  config: Record<string,any>;// VibeCI config
  logger: (msg:string)=>void;
}
```
Return either `true` (pass) or an object `{message:string, severity:'error'|'warn'}` to fail the check.

## Publishing a plugin
1. `npm login`
2. `npm publish --access public`
3. Add the plugin name to your project's `README.md` badge list.

---

*For detailed implementation examples, see the `plugins/example` folder in the VibeCI repo.*