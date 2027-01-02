## ADDED Requirements

### Requirement: Downloads view
The app SHALL show packages and files with their progress, speed, time left and state.

#### Scenario: Running download
- **GIVEN** a download at 50 of 100 MiB with 10 MiB per second
- **WHEN** the user opens the downloads
- **THEN** the download's row has 50%, 10 MiB/s and 5 seconds left

#### Scenario: Package sums up its files
- **GIVEN** a package of two files of 100 MiB, one finished and one with 50 MiB downloaded
- **WHEN** the user closes the package
- **THEN** its row shows 75%

#### Scenario: Failed download
- **WHEN** a download has failed
- **THEN** its row shows the reason and offers to try again

#### Scenario: Empty list
- **GIVEN** an app without downloads
- **WHEN** the user opens the downloads
- **THEN** it says how to add the first link

#### Scenario: Long list
- **GIVEN** 10,000 downloads
- **WHEN** the user scrolls
- **THEN** only visible rows are drawn

#### Scenario: Start over with something downloaded
- **GIVEN** a download at 50 of 100 MiB
- **WHEN** the user starts it over
- **THEN** the app asks first
- **AND** it says that 50 MiB would be thrown away

#### Scenario: Start over with nothing downloaded
- **GIVEN** a paused download without any bytes
- **WHEN** the user starts it over
- **THEN** it starts without a question

#### Scenario: Remove an unfinished download
- **GIVEN** a download at 50 of 100 MiB
- **WHEN** the user removes it
- **THEN** the app asks first
- **AND** it says that 50 MiB would be thrown away

#### Scenario: Remove a finished download
- **GIVEN** a finished download
- **WHEN** the user removes it
- **THEN** it is gone from the list without a question
- **AND** the app says that the file stays in `/downloads`

#### Scenario: Remove with the keyboard
- **GIVEN** a picked download without any bytes
- **WHEN** the user presses Delete
- **THEN** it is gone from the list without a question

#### Scenario: Clear finished downloads
- **GIVEN** a finished and a running download
- **WHEN** the user clears the finished ones
- **THEN** only the running one is in the list

#### Scenario: Nothing to clear
- **GIVEN** a list without finished downloads
- **WHEN** the user opens the downloads
- **THEN** it has no button to clear finished ones

#### Scenario: Open the folder
- **GIVEN** a package whose folder is `/films`
- **WHEN** the user opens the folder of the package
- **THEN** the desktop is asked to open `/films`

#### Scenario: Disable a waiting download
- **GIVEN** a waiting download
- **WHEN** the user disables it
- **THEN** its row says that it is disabled

#### Scenario: Enable a disabled download
- **GIVEN** a disabled download
- **WHEN** the user enables it
- **THEN** its row says that it is waiting

#### Scenario: Close a package with its arrow
- **GIVEN** a package `Films` with the file `film.mkv`
- **WHEN** the user clicks the arrow in the row of `Films`
- **THEN** the row of `film.mkv` is hidden
- **AND** the row of `Films` is still shown

#### Scenario: Nothing is picked
- **GIVEN** a list in which no row is picked
- **WHEN** the user opens the downloads
- **THEN** there is no button to pause or to remove a row

#### Scenario: A row is picked
- **GIVEN** a list in which no row is picked
- **WHEN** the user clicks the row of `film.mkv`
- **THEN** there are buttons to pause and to remove it

#### Scenario: Site of a download in a wide window
- **GIVEN** the download `film.mkv` from `files.test`
- **WHEN** the user makes the window 1100 points wide
- **THEN** the row of `film.mkv` shows `files.test`

#### Scenario: Site of a download in a narrow window
- **GIVEN** the download `film.mkv` from `files.test`, in a window 900 points wide
- **WHEN** the user clicks the row of `film.mkv`
- **THEN** the line under the list says that it is from `files.test`

### Requirement: Picking several rows
The user SHALL be able to pick several rows of the downloads and of the link grabber, with the mouse and with the keyboard. Each action SHALL be for all of them, and SHALL ask at most once.

#### Scenario: Pick a second row
- **GIVEN** the downloads `a.bin`, `b.bin` and `c.bin`, of which `a.bin` is picked
- **WHEN** the user holds Ctrl and clicks the row of `c.bin`
- **THEN** the rows of `a.bin` and `c.bin` are picked, and that of `b.bin` is not

#### Scenario: Pick a range
- **GIVEN** the downloads `a.bin`, `b.bin` and `c.bin`, of which `a.bin` is picked
- **WHEN** the user holds Shift and clicks the row of `c.bin`
- **THEN** the rows of `a.bin`, `b.bin` and `c.bin` are picked

#### Scenario: Pick everything
- **GIVEN** the downloads `a.bin`, `b.bin` and `c.bin`, of which `a.bin` is picked
- **WHEN** the user presses Ctrl+A
- **THEN** every row of the list is picked

#### Scenario: Pause several downloads
- **GIVEN** the running downloads `a.bin`, `b.bin` and `c.bin`, of which `a.bin` and `c.bin` are picked
- **WHEN** the user presses the button `Pause 2`
- **THEN** `a.bin` and `c.bin` are paused, and `b.bin` is still running

#### Scenario: Remove several downloads
- **GIVEN** the running downloads `a.bin`, `b.bin` and `c.bin`, of which `a.bin` and `c.bin` are picked
- **WHEN** the user presses Delete
- **THEN** one question asks whether to remove 2 downloads
- **AND** `a.bin`, `b.bin` and `c.bin` are still in the list

#### Scenario: Remove several links
- **GIVEN** a question whether to remove the links `a.bin` and `c.bin` from a link grabber that also has `b.bin`
- **WHEN** the user presses the button `Remove`
- **THEN** the link grabber shows the file `b.bin` and no other

### Requirement: Menu of a row
The actions for what is picked SHALL also be in a menu, which the mouse and the keyboard can open and use.

#### Scenario: Open the menu with the mouse
- **GIVEN** the downloads `a.bin`, `b.bin` and `c.bin`, of which `a.bin` is picked
- **WHEN** the user clicks the row of `b.bin` with the right mouse button
- **THEN** only the row of `b.bin` is picked
- **AND** a menu is open that has `Pause`, `Move to bottom` and `Remove`

#### Scenario: Open the menu with the keyboard
- **GIVEN** the downloads `a.bin`, `b.bin` and `c.bin`, of which `a.bin` is picked
- **WHEN** the user presses Shift+F10
- **THEN** a menu is open that has `Pause`, `Move to bottom` and `Remove`
- **AND** the keyboard focus is on the button `Pause` of the menu

#### Scenario: Move a download to the end
- **GIVEN** the list shows `a.bin`, `b.bin` and `c.bin`, in this order
- **AND** the menu is open, after a right click on `a.bin`
- **WHEN** the user chooses `Move to bottom` in the menu
- **THEN** the list has `b.bin`, `c.bin` and `a.bin`, in this order

#### Scenario: Close the menu
- **GIVEN** the list shows `a.bin`, `b.bin` and `c.bin`, in this order
- **AND** the menu is open, after a right click on `a.bin`
- **WHEN** the user presses Escape
- **THEN** the menu is closed, and the keyboard focus is on the download list

### Requirement: Title bar
The window SHALL always have a title bar with which the user can move, maximise, minimise and close it.

#### Scenario: Desktop that draws no title bar
- **GIVEN** a Wayland desktop that leaves the title bar to the app
- **WHEN** the window opens
- **THEN** it has a bar with its title and buttons to minimise, maximise and close
- **AND** dragging the bar moves the window

#### Scenario: Desktop that draws a title bar
- **GIVEN** a Wayland desktop that does not leave the title bar to the app
- **WHEN** the window opens
- **THEN** the window draws no title bar of its own

### Requirement: Tab bar
The tab bar SHALL have only what the user needs again and again. Anything else SHALL be in the settings.

#### Scenario: Import is a tab before the first import
- **GIVEN** an app in which nothing was ever imported
- **WHEN** the user opens the downloads
- **THEN** the tab `Import` is in the tab bar

#### Scenario: After an import
- **GIVEN** an app in which something was imported from JDownloader before
- **WHEN** the user opens the downloads
- **THEN** the tab `Import` is not in the tab bar

#### Scenario: Import again
- **GIVEN** an app in which something was imported from JDownloader before
- **WHEN** the user presses `Import from JDownloader` in the settings
- **THEN** the window shows the field for the JDownloader folder

#### Scenario: Light colours
- **GIVEN** a window with dark colours
- **WHEN** the user picks `Light` in the settings, under Colours
- **THEN** the window has light colours

### Requirement: Adding links
The user SHALL be able to add links by pasting them anywhere or through a dialog.

#### Scenario: Paste in the window
- **WHEN** the user pastes text with links into the window
- **THEN** the link grabber opens and has them

#### Scenario: Add dialog
- **WHEN** the user adds links with a folder, a package name and a password
- **THEN** the new package has all three

#### Scenario: Several links in one field
- **GIVEN** the dialog for adding links, with an empty field for the links
- **WHEN** the user pastes three links into the field, each on a line of its own
- **THEN** the dialog says `3 links` under the field

#### Scenario: Text that is not a link
- **GIVEN** the dialog for adding links, with an empty field for the links
- **WHEN** the user types `https://files.test/a.bin`, and on the next line `files.test/b.bin`
- **THEN** the dialog says that there is 1 link, and that `files.test/b.bin` is not a link

### Requirement: Speed limit at hand
The window SHALL always show the speed of all downloads, and the speed limit if there is one. A click on it SHALL let the user change the limit.

#### Scenario: Open the limit from the status line
- **GIVEN** the tab `Downloads` is open
- **AND** the speed limit is set to 0, which means no limit
- **WHEN** the user clicks the speed at the bottom of the window
- **THEN** a dialog asks for the speed limit, with the keyboard focus in its field

#### Scenario: Set a limit
- **GIVEN** the dialog that asks for the speed limit, in an app without one
- **WHEN** the user enters `2048` as the limit in KiB/s
- **THEN** the speed limit is 2048 KiB/s
- **AND** the lowest 30 points of the window show `0 bytes/s, limit 2 MiB/s`

#### Scenario: Remove the limit
- **GIVEN** the dialog that asks for the speed limit, in an app with a limit of 2048 KiB/s
- **WHEN** the user presses the button `No limit`
- **THEN** the app has no speed limit

### Requirement: Link grabber view
The link grabber SHALL show what it collects, and SHALL say where links go when they leave it.

#### Scenario: Start all links
- **GIVEN** three links in the link grabber
- **WHEN** the user starts all links
- **THEN** the link grabber has no links any more
- **AND** it says that 3 links went to the downloads

#### Scenario: Go to the started links
- **GIVEN** three links that went from the link grabber to the downloads, while the link grabber is still open
- **WHEN** the user presses the button `Go to downloads`
- **THEN** the downloads are shown, with the three links

#### Scenario: Remove a link with the keyboard
- **GIVEN** a picked link in the link grabber
- **WHEN** the user presses Delete
- **THEN** the link is gone from the link grabber

#### Scenario: Narrow window
- **GIVEN** three links in the link grabber
- **WHEN** the user makes the window 640 points wide
- **THEN** the file name of each link is inside the window, and wide enough to read

### Requirement: Questions
Questions SHALL wait for the user without stopping downloads that do not need an answer.

#### Scenario: Captcha question
- **WHEN** a download needs a captcha
- **THEN** the picture, the host and the number of waiting captchas are shown

#### Scenario: Several questions
- **GIVEN** a captcha and a question for a password
- **WHEN** the user answers the first
- **THEN** the other is shown

#### Scenario: Closing during downloads
- **GIVEN** running downloads
- **WHEN** the user closes the window
- **THEN** the app asks first, and says which downloads cannot resume

### Requirement: Questions before something is lost or saved elsewhere
The window SHALL ask the user before it saves outside the download folder, goes past an unpacking limit, or loses downloaded data.

#### Scenario: Folder outside the download folder
- **GIVEN** a package from a job file that asks for the folder `/archive/films`, while the download folder is `/downloads`
- **WHEN** the user starts the package
- **THEN** the window shows `/archive/films` and asks whether to allow it
- **AND** the package is still in the link grabber, and not in the download list

#### Scenario: Allowing the folder
- **GIVEN** the question whether a package may go to `/archive/films`
- **WHEN** the user allows the folder
- **THEN** the package starts, with `/archive/films` as its folder

#### Scenario: Using the own download folder
- **GIVEN** the question whether a package may go to `/archive/films`
- **WHEN** the user chooses their download folder
- **THEN** the package starts, with the download folder as its folder

#### Scenario: Limit reached
- **WHEN** an archive stops at the unpacking limit of 50 GiB
- **THEN** the question names the limit and how much was unpacked
- **AND** nobody has asked to unpack the archive anyway

#### Scenario: Going on after the limit
- **GIVEN** the question about an archive that stopped at a limit
- **WHEN** the user chooses to unpack the archive anyway
- **THEN** the app is asked to unpack that archive anyway

#### Scenario: Pause that loses data
- **GIVEN** a running download at 50 of 100 MiB, whose server cannot resume
- **WHEN** the user pauses it
- **THEN** it says that 50 MiB would be thrown away
- **AND** the download still runs

#### Scenario: Confirming the pause
- **GIVEN** the question before a pause that loses data
- **WHEN** the user presses `Pause and throw away`
- **THEN** the download is paused

#### Scenario: File that changed on the server
- **GIVEN** a running download at 50 of 100 MiB
- **WHEN** the app finds that the file on the server has changed
- **THEN** the window asks whether to start over, and says that 50 MiB would be thrown away
- **AND** the download is paused, and keeps its 50 MiB

#### Scenario: Starting over with the changed file
- **GIVEN** the question about a file that changed on the server
- **WHEN** the user presses `Start over`
- **THEN** the download runs again, from the beginning

### Requirement: Ways to sign in
The window SHALL offer every way to sign in that a service's plugin names, in the plugin's order, and begin with the first.

#### Scenario: Service with two ways to sign in
- **WHEN** the user starts to add an account of `Example Box`
- **THEN** the window shows the code, and offers the API key as the other way

#### Scenario: Taking the other way
- **GIVEN** the window shows a code, and offers the API key as the other way
- **WHEN** the user takes the API key instead
- **THEN** the window asks for the API key and offers the code, and the app no longer waits for that code

### Requirement: Passphrase for saved logins
Where saved logins are in a file, the user SHALL be able to set, change and remove a passphrase in the window. Changing and removing it SHALL need the present one. The window SHALL never show it.

#### Scenario: Passphrase asked at the start
- **WHEN** the app starts with locked accounts
- **THEN** a dialog asks for the passphrase, with the keyboard in its field

#### Scenario: Passphrase put off
- **GIVEN** the dialog that asks for the passphrase
- **WHEN** the user presses `Later`
- **THEN** the dialog is gone
- **AND** the window shows the text `Accounts are locked`
- **AND** the button `Unlock accounts` opens the dialog again

#### Scenario: Wrong passphrase
- **GIVEN** the dialog that asks for the passphrase
- **WHEN** the user enters a wrong one
- **THEN** the dialog says that the passphrase is wrong
- **AND** the accounts are still locked

#### Scenario: Setting a passphrase
- **WHEN** the user types the new passphrase `open sesame` twice and saves it
- **THEN** the saved logins are encrypted with `open sesame`
- **AND** the window does not show `open sesame`

#### Scenario: Typing mistake in a new passphrase
- **WHEN** the user types `open sesame` and then `open sesam` as the new passphrase
- **THEN** the dialog says that the two were not the same
- **AND** no passphrase is set

#### Scenario: Changing the passphrase
- **GIVEN** unlocked accounts with the passphrase `open sesame`
- **WHEN** the user enters `open sesame` and twice the new passphrase `open barley`
- **THEN** the saved logins are encrypted with `open barley`

#### Scenario: Removing without knowing the passphrase
- **GIVEN** unlocked accounts with the passphrase `open sesame`
- **WHEN** the user tries to remove the passphrase with `open sesam`
- **THEN** the dialog to remove it says that the passphrase is wrong
- **AND** the saved logins are encrypted with `open sesame`

#### Scenario: Forgotten passphrase
- **GIVEN** the dialog that asks for the passphrase
- **WHEN** the user says that they forgot it
- **THEN** the dialog warns that the saved logins will be lost
- **AND** no saved login is deleted, and the accounts are still locked

### Requirement: Privacy view
The app SHALL show its consents, and the hosts it has contacted and why. The user SHALL be able to delete all app data there.

#### Scenario: Activity list
- **GIVEN** a download from `files.test`
- **WHEN** the user opens the activity list
- **THEN** it has `files.test` and the link it was for

#### Scenario: Long activity list
- **GIVEN** an app that has made 5003 requests
- **WHEN** the user opens the activity list
- **THEN** it has the newest 5000, and says that 3 older ones are left out

#### Scenario: Consents in one place
- **WHEN** the user opens the privacy settings
- **THEN** every consent is listed with its text and a switch

#### Scenario: Deleting all app data asks first
- **WHEN** the user presses `Delete all app data`
- **THEN** the app asks whether to delete it, with the focus on `Keep my data`
- **AND** the question names the settings, the download list, the accounts, the plugins and the crash details
- **AND** the question says that unfinished downloads are deleted, and that finished files stay

#### Scenario: User keeps the app data
- **GIVEN** an app with a download, which asks whether to delete all app data
- **WHEN** the user presses `Keep my data`
- **THEN** the question is gone, and the download is still in the list

#### Scenario: User deletes the app data
- **GIVEN** an app with a download, which asks whether to delete all app data
- **WHEN** the user presses `Delete the data`
- **THEN** the download list is empty
- **AND** the app says that finished files are still there

### Requirement: Keyboard and readability
Every action SHALL be possible with the keyboard, and state SHALL NOT be shown by colour alone.

#### Scenario: Keyboard only
- **WHEN** the user opens every view, and goes round its controls with the Tab key
- **THEN** each control gets the focus once, in reading order, and the focus is visible

#### Scenario: Move a link by keyboard
- **GIVEN** the packages `one` and `two` with one link each
- **WHEN** the user moves the first link to the package `two` with the keys Tab, Down and Enter
- **THEN** only the package `two` is left, and it has both links

#### Scenario: State without colour
- **WHEN** a download is running, paused, finished or failed
- **THEN** each has its own word or symbol

#### Scenario: Names for screen readers
- **WHEN** a view is drawn
- **THEN** each control has a name and a role
