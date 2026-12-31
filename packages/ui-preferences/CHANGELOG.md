# Changelog

## [0.4.0]

- Add an account-wide Accent color picker with swatches from Earendil’s design system. Accents follow Pi Roam’s light and dark appearance.
- Lay out accent swatches horizontally below the setting label on small screens, wrapping as needed.
- Apply the selected accent to the top-bar account button without recoloring informational notices.
- Place Chat font directly below UI font.

## [0.3.2]

- Label the default Chat text size option “Normal (default)”.

## [0.3.1]

- Rename the Pi Roam plugin ID to `trongthanh.ui-preferences`. Saved preferences under the previous ID are not migrated.

## [0.3.0]

- Add an account-wide Chat text size preference for sent and received messages. Choose Small, Large, or Extra large, or keep Pi Roam’s default. The setting applies on desktop and mobile without resizing the composer or menus.

## [0.2.0]

- Discover installed fonts in the local Pi Roam desktop app: a curated list of sans and serif families for UI and chat, and the machine's fixed-width families for monospace.
- Use the UI font in the chat input. Chat prose now inherits the UI font by default, with its own optional override. Existing saved choices are preserved.
- Put the built-in font or inherit option first in each font selector. Source Serif 4 is no longer bundled; it is available when installed locally.

## [0.1.0]

Initial release: choose SF Pro Display for the UI, SF Mono for code, and Source Serif 4 for chat prose. Includes Dracula-inspired (the default), Catppuccin, One Dark-inspired, GitHub-inspired, and Solarized-inspired syntax palettes, each with light and dark variants.
