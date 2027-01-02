## ADDED Requirements

### Requirement: Finding links
The grabber SHALL find every HTTP and HTTPS link in text, whatever surrounds it.

#### Scenario: Links in prose
- **WHEN** the user pastes `Get https://files.test/a.zip, then (https://files.test/b.zip).`
- **THEN** the grabber has `https://files.test/a.zip` and `https://files.test/b.zip`

#### Scenario: Links in HTML
- **WHEN** the user pastes `<a href="https://files.test/a.zip?x=1&amp;y=2">`
- **THEN** the grabber has `https://files.test/a.zip?x=1&y=2`

#### Scenario: Text without links
- **WHEN** the user pastes `See you on Friday. Bring the files (and the cake) - http is not enough.`
- **THEN** the grabber stays as it was and says that it found none

#### Scenario: Same link twice
- **GIVEN** the user has pasted `https://files.test/a.zip`
- **WHEN** the user pastes `https://files.test/a.zip`
- **THEN** the grabber has `https://files.test/a.zip`

#### Scenario: Link that is already downloaded
- **GIVEN** a finished download of `https://files.test/a.zip`
- **WHEN** the user pastes `https://files.test/a.zip`
- **THEN** the grabber marks it as already downloaded
- **AND** it stays in the grabber, and no download is added

#### Scenario: Very large paste
- **WHEN** the user pastes 5 MiB of text with 10,000 links
- **THEN** all 10,000 are found within 2 seconds

### Requirement: Online check
The grabber SHALL check each link and show its name, size and state before the download starts.

#### Scenario: File is online
- **GIVEN** a server with a 10 MiB file
- **WHEN** its link is checked
- **THEN** the grabber shows its name, 10 MiB and `online`

#### Scenario: File is gone
- **GIVEN** a server that answers 404
- **WHEN** its link is checked
- **THEN** the grabber shows `offline`

#### Scenario: Check is not possible
- **GIVEN** a server that does not answer
- **WHEN** its link is checked
- **THEN** the grabber shows `unknown`, and the download can still be started

#### Scenario: Link leads to a web page
- **GIVEN** a link without a plugin whose answer is an HTML page
- **WHEN** it is checked
- **THEN** the grabber says that it is a page and not a file

### Requirement: Packages
The grabber SHALL put related files into one package, and the user SHALL be able to change that.

#### Scenario: Archive parts
- **WHEN** `film.part1.rar`, `film.part2.rar` and `film.part3.rar` are added
- **THEN** they are in one package called `film`

#### Scenario: Unrelated files
- **WHEN** `song.mp3` and `manual.pdf` are added in separate steps
- **THEN** they are in separate packages

#### Scenario: Name from the source
- **WHEN** links arrive with the package name `Holiday`
- **THEN** they are in one package called `Holiday`

#### Scenario: Missing part
- **WHEN** parts 1 and 3 of an archive are added, but not part 2
- **THEN** the package is marked as incomplete

#### Scenario: User moves a file
- **WHEN** the user moves a file to another package
- **THEN** it stays there after later checks

### Requirement: Starting downloads
Links SHALL wait in the grabber until the user starts them, unless the user chose to start them automatically.

#### Scenario: User starts a package
- **WHEN** the user starts a package
- **THEN** its files move to the download list in the same order

#### Scenario: Automatic start
- **GIVEN** automatic start is on
- **WHEN** all links of a package are checked and online
- **THEN** the package moves to the download list

### Requirement: Clipboard watching
Clipboard watching SHALL be off until the user turns it on, and SHALL keep only links.

#### Scenario: Off by default
- **GIVEN** a new installation
- **WHEN** the user copies a link
- **THEN** the app does not read the clipboard

#### Scenario: Text without a link is forgotten
- **GIVEN** clipboard watching is on
- **WHEN** the user copies a password
- **THEN** it is not in the grabber, in the saved state or in what the user is told

#### Scenario: Local address from the clipboard
- **GIVEN** clipboard watching is on
- **WHEN** the user copies a link to a private address
- **THEN** nothing is sent to that address, and the link says why it was not checked

### Requirement: Links survive a restart
The link grabber SHALL have the same packages and links after a restart as before it, whatever way they came in.

#### Scenario: Links that wait
- **GIVEN** a package of two links in the link grabber, with a name, a folder and a password
- **WHEN** the app is started again
- **THEN** the link grabber has the package with the same links, name, folder and password

#### Scenario: Links of a web page
- **GIVEN** a link that a web page sent
- **WHEN** the app is started again
- **THEN** the link still counts as one of that page

#### Scenario: Links that the user removed
- **GIVEN** a link that the user removed from the link grabber
- **WHEN** the app is started again
- **THEN** the link grabber does not have it
