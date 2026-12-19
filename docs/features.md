# What Mullion can do

Mullion is a browser window that shows only the page. Use it for a page you want to leave open: a dashboard, a
player, a clock, a document. This page shows what you can do with it.

![A wind map in Mullion. Clicking the title shows the navigation bar, a new tab opens Wikipedia, and a right-click shows the page menu](images/demo.gif)

- [See only the page](#see-only-the-page)
- [Call the navigation bar only when you need it](#call-the-navigation-bar-only-when-you-need-it)
- [Run a script after the page loads](#run-a-script-after-the-page-loads)
- [Keep a page in the menu bar](#keep-a-page-in-the-menu-bar)
- [Take a screenshot or open the page somewhere else](#take-a-screenshot-or-open-the-page-somewhere-else)
- [Open the page on your phone with a QR code](#open-the-page-on-your-phone-with-a-qr-code)
- [Keep it on top, and come back to the same pages](#keep-it-on-top-and-come-back-to-the-same-pages)
- [Open local files and HTML](#open-local-files-and-html)

All options are given when Mullion starts. With the Homebrew cask, pass them through `open`:

```shell
open -a Mullion --args https://earth.nullschool.net/ --width 960 --height 600
```

## See only the page

![An animated wind map in Mullion. Above the page there is only a thin bar with the window buttons and the page title](images/only-the-page.png)

There is no address bar, no tab strip and no toolbar. Above the page there is one thin bar (30px) with the window
buttons, the page's icon and its title. Drag it to move the window. The bar does not cover the page.

**View → Show URL in Title Bar** (or `--show-url`) shows the address there instead of the title. `--title` sets a
title that the page cannot change. `--frame` gives you the normal window frame of the OS instead.

## Call the navigation bar only when you need it

![The navigation bar is open under the title bar: three tabs (the wind map, Wikipedia and GitHub), back, forward, reload and the address field](images/navigation-bar.png)

Click the title, or press `Cmd+L`, and the navigation bar comes down with the address field, back, forward, reload
and the tabs. Click in the page or press `Esc` and it goes away again. Resting the pointer on the top edge of the
page shows it for two seconds.

Give several URLs or files and they open as tabs. `Cmd+T` opens a new tab. However many tabs are open, a window left
alone shows only the page. Text in the address field that is not a URL is searched on Google.

## Run a script after the page loads

![Mullion opened Wikipedia and a script typed "Stained glass" into the search field, so the suggestions are open](images/script-after-load.png)

`--js` runs JavaScript after the page loads. `--playwright` runs code written for Playwright, so a script you
recorded with Playwright's code generator can start a player, log in to a dashboard or click through a cookie
banner:

```shell
open -a Mullion --args https://en.wikipedia.org/wiki/Main_Page \
  --playwright "await page.fill('#searchInput', 'Stained glass')"
```

`page.click`, `page.fill`, `page.waitForSelector`, `expect(...)` and others work and wait for the element as in
Playwright. You can give several scripts; they run in order. By default they run for the pages you named and when
you choose **Restart**, not for pages you reach by clicking links. `--js-every-load` runs them after every
navigation.

## Keep a page in the menu bar

![A world clock page (a local HTML file) shown as a small window under Mullion's icon in the menu bar](images/menubar.png)

With `--menubar`, Mullion has no Dock icon. The page opens as a small window under an icon in the menu bar. Click
the icon to show or hide it; clicking somewhere else hides it. Right-click the icon for **Reload**, **Restart** and
**Close**.

```shell
open -a Mullion --args --menubar --width 320 --height 420 ~/dashboards/clock.html
```

## Take a screenshot or open the page somewhere else

![The page menu that opens with a right-click: Back, Forward, Reload, Show Navigation Bar, Take Screenshot, Open in Default Browser, Show QR Code and Restart](images/page-menu.png)

Right-click the page for:

- **Take Screenshot**: saves a PNG of the page to your Downloads folder and shows it in Finder (`Cmd+Shift+S`)
- **Open in Default Browser**: opens the same page in your usual browser
- **Show QR Code**: see the next section
- **Restart**: goes back to the pages you started with and runs the scripts again

## Open the page on your phone with a QR code

![A window with a QR code of https://en.wikipedia.org/wiki/Mullion](images/qr-code.png)

**Show QR Code** shows the address of the page as a QR code, so you can open it on your phone. The code is made
inside Mullion; the address is not sent anywhere.

## Keep it on top, and come back to the same pages

`--always-on-top` keeps the window above other windows, for a video or a status page you want to watch while you
work. `--zoom 0.8` makes a page smaller to fit a small window, and `Cmd+Plus` / `Cmd+Minus` change it later.
`--restore` opens the pages of the previous session again.

## Open local files and HTML

A target can be a local file: PDFs, images, audio, video and HTML open in the viewers built into Chromium.
`--html '<h1>Hello</h1>'` and `--html-file page.html` show HTML, and `-` reads HTML from standard input when you
run the executable inside the app.
