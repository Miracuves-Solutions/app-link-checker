# App link checker

Check the two website files that let links open in your iPhone and Android app: `apple-app-site-association` and `assetlinks.json`.

**[Open the tool](https://miracuves-solutions.github.io/app-link-checker/)**

## Run it yourself

There is nothing to install or build. Serve the folder and open it in a browser:

```
python3 -m http.server 8000
```

Run the tests with Node:

```
node test.mjs
```

`check.js` holds the checks and does not use the network. The page contacts Google only when someone presses "Load from my website".

## Note

Miracuves is not affiliated with Apple or Google.

## License

The code is available under the [MIT License](LICENSE). The Miracuves name and logo are not included, so replace them if you publish your own version.

Made by [Miracuves](https://miracuves.com/), who build web, Android and iOS products.
