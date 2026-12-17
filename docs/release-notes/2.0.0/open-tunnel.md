TunnelWall 2.0.0

Changes since 1.2.1.

What's new
- "Trust my home Wi-Fi as HomeNet sees it": off by default. When HomeNet says you are home, TunnelWall treats that Wi-Fi as trusted, even without precise location.
- The VPN notification has Disconnect, or Stop blocking while the kill switch holds.
- A Quick Settings tile shows the tunnel and disconnects it after you unlock.
- Relays that worked for you are tried first, and the last 10 are kept for when the list can't load.
- The relay list no longer refreshes by itself on mobile data. Pull to refresh still works.
- Mobile data budget: set your billing day and an optional cap, and see what is left on the Firewall tab.
- Split tunnel lets you pick apps from a list.
- Settings > Move to a new phone saves your settings in a file sealed with a passphrase. Importing never turns on the VPN, Shields, Trusted Wi-Fi or the firewall, and asks separately about the kill switch.

What changed
- The shield status is shared only with Halo, Inflow and Deputy.
- Auto-select moves on to the next relay when one can't start.
- The traffic meter no longer runs while the app is off screen, which saves battery.
- TunnelWall no longer asks for overlay, storage or vibrate permissions.

What you need to do
- Add the tile from the Quick Settings edit screen if you want it.
- Release TunnelWall before Inflow and Deputy, so their "This Wi-Fi isn't trusted" line can read it.
- Keep your passphrase for the settings file: without it the file can't be opened.
