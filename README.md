# jinglefork 🍲

A tiny, no-backend "what have I cooked / what do I want to cook" tracker.
Dishes float around the screen like the old DVD-logo screensaver. Click one
to see the recipe. Hosted entirely on GitHub Pages; data lives in a single
public CSV file in an S3 bucket.

There is no login system. "Accounts" are just a name you put in the URL
(`?account_name=yourname`) that's used to tag and filter rows in the CSV.
Anyone who has your link and account name can see and add to your dishes —
this app is designed for personal/family use, not for storing anything
sensitive.

## One-time setup

### 1. Create the S3 bucket and seed file

1. Create an S3 bucket (any region). Note its name and region.
2. Upload a file named `dishes.csv` containing just the header row:
   ```
   account_name,dish_id,name,recipe,created_at
   ```
3. **Disable "Block all public access"** on the bucket (Permissions tab).
4. Add a bucket policy allowing public read and write on the CSV object.
   Since this app has no backend and no auth, writes are unsigned PUT
   requests from the browser — anyone with the object URL can overwrite
   the file. Example policy (replace `YOUR-BUCKET-NAME`):
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "PublicReadWriteDishesCsv",
         "Effect": "Allow",
         "Principal": "*",
         "Action": ["s3:GetObject", "s3:PutObject"],
         "Resource": "arn:aws:s3:::YOUR-BUCKET-NAME/dishes.csv"
       }
     ]
   }
   ```
5. Add a CORS configuration (Permissions tab → Cross-origin resource
   sharing) so your GitHub Pages origin can GET/PUT the file:
   ```json
   [
     {
       "AllowedOrigins": ["https://YOUR-GITHUB-USERNAME.github.io"],
       "AllowedMethods": ["GET", "PUT"],
       "AllowedHeaders": ["*"]
     }
   ]
   ```

   (You can use `"*"` for `AllowedOrigins` while testing, then lock it
   down once your Pages URL is live.)

### 2. Point the app at your bucket

Edit `app.js` and set `CSV_URL` to your object's public URL, e.g.:

```js
const CSV_URL = 'https://YOUR-BUCKET-NAME.s3.YOUR-REGION.amazonaws.com/dishes.csv';
```

### 3. Deploy to GitHub Pages

1. Push this folder to a GitHub repo.
2. In the repo's **Settings → Pages**, set the source to the branch/folder
   containing `index.html` (e.g. `main` / root, or `main` / `docs` if you
   move files there).
3. Your app will be live at `https://YOUR-GITHUB-USERNAME.github.io/REPO-NAME/`.

### 4. Give someone their own "account"

Send them a link with a unique `account_name`, e.g.:

```
https://YOUR-GITHUB-USERNAME.github.io/REPO-NAME/?account_name=alice
```

They can add this to their phone's home screen (Share → Add to Home
Screen on iOS, or the browser menu on Android) so it opens like a normal
app. Each distinct `account_name` sees only its own dishes.

## Local development

When the app is opened from `localhost`/`127.0.0.1`, it reads and writes
`mock_data/dishes.csv` and `mock_data/accounts.csv` instead of the real S3
bucket, so local testing never touches production data.

`npx serve` (or any static-only server) can't handle the PUT requests the
app uses to save, so use the bundled dev server instead:

```
node scripts/dev-server.js
```

Then open `http://localhost:8000/`. Saves/deletes made locally are written
straight to the `mock_data/*.csv` files, the same way the deployed app
writes to S3.

## Notes & limitations

- **No locking.** If two people (or two tabs) save a dish at nearly the
  same instant, one write can silently overwrite the other's. Fine for
  casual personal use; not suitable for high-concurrency use.
- **No auth.** The `account_name` is not a password — it's just a
  namespace. Don't put anything sensitive in a dish name or recipe.
- **Icons are placeholders.** Each dish gets a small deterministic
  pixel-art icon generated from a hash of its name (`icon.js`). Swapping
  in real Claude-generated icons is a documented reach goal — see the
  comment at the top of `icon.js` for the hook point.

## Local development

No build step. Just serve the folder and open it with an `account_name`:

```
npx serve .
# then open http://localhost:3000/?account_name=test
```
