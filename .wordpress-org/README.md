# wordpress.org listing media

Nothing in this directory ships in the plugin zip. It maps to the `assets/`
directory at the **root** of the wordpress.org SVN repository — a sibling of
`trunk/`, not the plugin's own `assets/` folder.

## Required

| File                | Size        | Notes                                                                 |
| ------------------- | ----------- | --------------------------------------------------------------------- |
| `screenshot-1.png`  | any, ~1280w | Admin bar node with the resolved template in its tooltip.              |
| `screenshot-2.png`  | any, ~1280w | Panel open on a CPT single — route, template, ACF, partials.           |
| `screenshot-3.png`  | any, ~1280w | Template section with every hierarchy candidate, winner flagged.       |
| `screenshot-4.png`  | any, ~1280w | Copied markdown report pasted into an AI coding assistant.             |
| `banner-772x250.png`| 772×250     | Listing header.                                                        |
| `banner-1544x500.png`| 1544×500   | Retina listing header.                                                 |
| `icon-128x128.png`  | 128×128     | Search results icon.                                                   |
| `icon-256x256.png`  | 256×256     | Retina search results icon.                                            |

Screenshot order and captions are driven by the `== Screenshots ==` section of
`readme.txt`. Renumbering the files without editing that section silently
mislabels them.

## Demo GIF

The GIF is for `README.md` and social posts, not for wordpress.org — the .org
listing does not animate. Ten seconds, no titles:

1. Frontend page loads, admin bar visible.
2. Click the **What Renders This** node; panel opens.
3. Click **Copy context**.
4. Paste into Claude Code; the file list is already there.

Record at 1280px wide or narrower and keep it under ~3 MB so GitHub renders it
inline.
