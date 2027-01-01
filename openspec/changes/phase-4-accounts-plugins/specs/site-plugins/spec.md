## ADDED Requirements

### Requirement: Choosing a plugin
Each link SHALL go to the plugin that declares its host, or be treated as a direct link if there is none.

#### Scenario: Known host
- **GIVEN** a plugin for `fakehost.test`
- **WHEN** `https://fakehost.test/f/123` is added
- **THEN** that plugin handles it

#### Scenario: Subdomain
- **GIVEN** a plugin for `fakehost.test`
- **WHEN** `https://www.fakehost.test/f/123` is added
- **THEN** that plugin handles it

#### Scenario: Similar host name
- **GIVEN** a plugin for `fakehost.test`
- **WHEN** `https://notfakehost.test/f/123` is added
- **THEN** it is treated as a direct link

#### Scenario: Two plugins for one host
- **WHEN** two plugins declare the same host
- **THEN** the build fails and names both

### Requirement: Limited plugins
A plugin SHALL have no access to files, network, processes, other plugins' data or the user's credentials, except through the host.

#### Scenario: Request to an undeclared host
- **GIVEN** a plugin that declares `fakehost.test`
- **WHEN** it asks the app for a page of `tracker.test`
- **THEN** the request is refused, and the link fails with `plugin error`

#### Scenario: Credentials stay with their host
- **GIVEN** a final download link on another host, `cdn.test`
- **WHEN** the download starts
- **THEN** the plugin's own host got the password
- **AND** `cdn.test` got the request for the file, without the password and without a cookie

#### Scenario: Redirect to another host
- **GIVEN** a page on a declared host that redirects to an undeclared host
- **WHEN** the plugin's request follows it
- **THEN** the declared host got the password and the cookie
- **AND** the undeclared host got neither the password nor the cookie

#### Scenario: Page that redirects to http
- **GIVEN** a page at `https://fakehost.test/f/1` that redirects to `http://fakehost.test/f/1`
- **WHEN** the plugin asks for the page
- **THEN** no server gets a request over `http`
- **AND** the link fails with `connection is not secure enough`

#### Scenario: File that redirects to http
- **GIVEN** a plugin's file at an `https` address that redirects to the same address over `http`
- **WHEN** the app downloads the file
- **THEN** no server gets a request over `http`
- **AND** the link fails with `connection is not secure enough`

#### Scenario: Page that shows the password
- **GIVEN** an account with the password `one&two "3"`
- **AND** a page that shows it as HTML, in two addresses, in a script and as base64
- **WHEN** the plugin gets the page
- **THEN** each of the 5 places has `(secret)` instead

#### Scenario: One secret inside another
- **GIVEN** an account with the password `blue`
- **AND** the account also has the token `sky-blue-77`
- **AND** a page with the text `Token: sky-blue-77.`
- **WHEN** the plugin gets the page
- **THEN** the page's text is `Token: (secret).`

#### Scenario: Endless plugin
- **WHEN** a plugin asks for a 51st request for one link
- **THEN** it is stopped, and other downloads go on

#### Scenario: Plugin that never answers
- **GIVEN** a plugin that runs in an endless loop
- **WHEN** the app works on its link, on a link of another plugin and on a running download
- **THEN** the app waits 5 seconds for its answer
- **AND** its link fails with `plugin error`, and links of other plugins go on

#### Scenario: Plugin crashes
- **WHEN** a plugin crashes while it reads a page
- **THEN** its link fails with `plugin error`, and the app and running downloads go on

#### Scenario: Plugin that widens its own access
- **GIVEN** a plugin whose manifest has `test_caps: [.Fs]`
- **WHEN** the access check runs
- **THEN** it fails before any of the plugin's code runs

### Requirement: Clear results
A plugin SHALL end in a download or in a reason that the user can act on.

#### Scenario: Free download with a wait
- **GIVEN** a host that makes free users wait 30 seconds
- **WHEN** a download starts
- **THEN** the remaining wait is shown, and the download starts after it

#### Scenario: Daily limit reached
- **WHEN** a host says that the limit is reached for 2 hours
- **THEN** downloads from it wait for 2 hours
- **AND** a download from another host goes on

#### Scenario: Site has changed
- **WHEN** a page does not have what the plugin expects
- **THEN** the link fails with `plugin out of date`
- **AND** the message names the plugin `Fake host`

#### Scenario: Link expires during a pause
- **GIVEN** a paused download whose direct link is no longer valid
- **WHEN** it continues
- **THEN** the plugin gets a new link, and the download resumes from its progress
