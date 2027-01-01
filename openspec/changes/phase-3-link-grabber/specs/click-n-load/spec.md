## ADDED Requirements

### Requirement: Compatible with existing pages
Pages made for JDownloader's Click'n'Load SHALL work without changes.

#### Scenario: Page looks for the app
- **WHEN** a page loads `http://127.0.0.1:9666/jdcheck.js`
- **THEN** the script sets `jdownloader` to true

#### Scenario: Plain links
- **WHEN** a page posts two links to `/flash/add`
- **THEN** both are in the grabber

#### Scenario: Encrypted links
- **GIVEN** links encrypted with the key `31323334353637383930393837363534`
- **WHEN** a page posts them to `/flash/addcrypted2` with a function that returns that key
- **THEN** the links are in the grabber

#### Scenario: Package name and password
- **WHEN** a page posts links with a package name and an archive password
- **THEN** the package has that name, and the password is used for unpacking

### Requirement: Refused input
Input that cannot be read safely SHALL be refused with a reason the user can see.

#### Scenario: Key function with logic
- **WHEN** a page posts a key function that does more than return one string
- **THEN** it is not run, and the user sees that the page is not supported

#### Scenario: Wrong key
- **WHEN** encrypted links do not decrypt to text
- **THEN** nothing is added, and the user sees the reason

#### Scenario: Request that is too large
- **WHEN** a page posts more than 10 MiB
- **THEN** the request is refused, and the app keeps running

### Requirement: Local only
Click'n'Load SHALL be reachable only from the same device, and SHALL never start a download by itself.

#### Scenario: Request from another device
- **WHEN** another device connects to port 9666
- **THEN** the connection is refused

#### Scenario: Foreign host name
- **WHEN** a request has the header `Host: evil.test`
- **THEN** it is refused

#### Scenario: Automatic start does not apply
- **GIVEN** automatic start is on
- **WHEN** a page sends links
- **THEN** they wait in the grabber, and the page's address is shown

#### Scenario: Port is taken
- **GIVEN** JDownloader is running and uses port 9666
- **WHEN** bDownloader starts
- **THEN** it starts without Click'n'Load and says which port is taken

#### Scenario: Turned off
- **WHEN** the user turns Click'n'Load off
- **THEN** nothing listens on port 9666
