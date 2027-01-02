# Privacy

This page covers two things: this site, and the plugins. The site is one of Andrew Connell's project sites, and the [privacy policy](https://www.andrewconnell.com/pages/privacy-policy/) for those sites covers it. This page adds what is particular here.

## When you visit this site

{{analytics}}

The site has no accounts, and the search on the home page runs in your browser. Any cookies that the site sets are for analytics, or remember your cookie choice for all of Andrew's project sites. The privacy policy lists them. If you pick a light or dark theme, your browser remembers the pick in its local storage.

The site's files are on GitHub Pages, and each request passes through Cloudflare on its way there, so both receive the IP address of a visitor. GitHub [logs the IP addresses of visitors](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#data-collection) for security.

## When you use a plugin

The plugins run in your own build, on your computer or your build server. None has telemetry or an install script, and none sends anything to this project or its maintainer. The [decision record](https://github.com/andrewconnell/heft-plugins/blob/main/docs/adrs/0002-no-telemetry-or-install-scripts.md) has the reasons.

A plugin calls a service only when that is its purpose, such as the upload of source maps, and its README says so.

npm counts how often each package is downloaded, and this site shows that number.
