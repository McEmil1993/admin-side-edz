# Disease reference images

These four files mirror the matching `app-side/assets/client-backgrounds/` files.
They are packaged with the admin repository so production builds do not require
the mobile backgrounds directory. Docker copies them to the existing shared
asset location; catalog image references remain unchanged.

When intentionally updating a bundled disease image, update both copies.
Admin-uploaded images use the database media pipeline instead.
