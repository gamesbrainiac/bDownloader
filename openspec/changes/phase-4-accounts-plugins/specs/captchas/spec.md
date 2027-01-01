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
Waiting captchas SHALL NOT block other downloads.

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
- **GIVEN** a captcha that is shown after two wrong answers
- **WHEN** the time in which it is valid runs out
- **THEN** it is replaced by a new one, without counting as a wrong answer
