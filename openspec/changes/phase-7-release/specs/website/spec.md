## ADDED Requirements

### Requirement: Feature showcase
The website SHALL show what bDownloader does, and what is not there yet.

#### Scenario: Before the first release
- **GIVEN** no release exists
- **WHEN** the page is opened
- **THEN** it says that the app is in development, and offers no download

#### Scenario: Pictures that are not the app
- **WHEN** the page shows a picture that is not a screenshot of the app
- **THEN** the picture is marked as a design preview

#### Scenario: Limits are named
- **WHEN** the page is opened
- **THEN** it says that Windows is experimental, and which JDownloader features are missing

### Requirement: Private website
The website SHALL NOT collect anything about its visitors.

#### Scenario: Nothing from other hosts
- **WHEN** the page is opened and scrolled to its end
- **THEN** the browser has asked only the website's own host

#### Scenario: Nothing stored
- **WHEN** the page is opened
- **THEN** it has set no cookies and stored nothing in the browser

### Requirement: Usable by everyone
The website SHALL work on small screens, with the keyboard, and without JavaScript.

#### Scenario: Small screen
- **WHEN** the page is opened at a width of 360 pixels
- **THEN** nothing is cut off, and the page does not scroll sideways

#### Scenario: Without JavaScript
- **GIVEN** a browser with JavaScript turned off
- **WHEN** the page is opened
- **THEN** all text and links are there
