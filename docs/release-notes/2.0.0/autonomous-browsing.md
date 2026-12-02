Autonomous Browsing 2.0.0

Changes since 0.1.0.

What's new
- Your AI key is no longer inside the installer. Add it once in Settings; it is sealed with the Mac's keychain.
- A routine opens only its own sites and the sites you allow in its Sites panel. A goal run asks you before it opens a new site.
- Schedule a read-only routine. It runs while the app is open, never clicks or types, and tells you when a run fails or needs you.

What changed
- A shared host such as s3.amazonaws.com no longer covers other owners' sites.
- The dry-run report leaves out user names and passwords in addresses.
- Hidden characters in page text are removed before it reaches the model.

What you need to do
- Add your AI key in Settings after installing.
- Rotate the AI Gateway key: every earlier installer carries the old one.
