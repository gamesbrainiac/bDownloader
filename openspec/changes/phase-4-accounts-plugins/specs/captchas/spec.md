## ADDED Requirements

### Requirement: Asking the user
Captchas SHALL be shown to the user, and never sent to a third party.

#### Scenario: Text captcha
- **GIVEN** a download that needs a text captcha
- **WHEN** the user types the right answer
- **THEN** the download starts

#### Scenario: Captcha where the user clicks
- **GIVEN** a captcha that asks for a point in a picture
- **WHEN** the picture is shown at twice its size, and the user clicks at 300, 80
- **THEN** the plugin gets the picture's own pixel 150, 40

#### Scenario: Wrong answer
- **WHEN** the answer is wrong
- **THEN** a new captcha is shown, up to 3 times

#### Scenario: Unsupported captcha
- **GIVEN** a host that uses a captcha we cannot show
- **WHEN** a download needs it
- **THEN** the link fails with `captcha not supported`, and the user can open the page in a browser

### Requirement: Not in the way
Waiting captchas SHALL NOT block other downloads. When a captcha's time is over, its host SHALL be asked for a new one only if the user wants it.

#### Scenario: Others go on
- **GIVEN** a download that waits for a captcha
- **WHEN** others are ready
- **THEN** they start

#### Scenario: Several captchas
- **GIVEN** three downloads that need captchas
- **WHEN** the user answers one
- **THEN** the captcha of the second download is shown, with 2 captchas left

#### Scenario: Skipped captcha
- **WHEN** the user skips a captcha
- **THEN** that download is passed over until the user starts it again

#### Scenario: Captcha runs out
- **GIVEN** a captcha that is shown
- **WHEN** its time runs out, and the app runs on for 10 hours without the user
- **THEN** its host was asked for 1 picture in all
- **AND** the window says `The picture has run out.`
- **AND** the window has the button `New picture`

#### Scenario: New picture
- **GIVEN** a captcha whose time ran out after two wrong answers
- **WHEN** the user presses `New picture`
- **THEN** its host is asked once for a new captcha, and the app shows it
- **AND** a third wrong answer still brings another captcha
