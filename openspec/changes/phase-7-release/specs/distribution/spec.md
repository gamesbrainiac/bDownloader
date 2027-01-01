## ADDED Requirements

### Requirement: Archives
Each release SHALL have an archive or installer for each platform, with checksums and the licences of everything in it.

#### Scenario: Runs on an empty system
- **GIVEN** a Linux container with only the documented requirements
- **WHEN** the archive is unpacked and the app starts
- **THEN** it downloads a file from the fake host

#### Scenario: Licences are complete
- **WHEN** an archive is built
- **THEN** it has a licence for every bundled package and for libcurl, or the build fails

#### Scenario: Test parts are left out
- **WHEN** an archive is built
- **THEN** it has neither the fake host nor its plugin

#### Scenario: Known security problem in libcurl
- **GIVEN** a libcurl version with a known serious security problem
- **WHEN** a release is prepared
- **THEN** it is refused, and the problem is named

### Requirement: Installers
Each release SHALL have an installer for macOS, Linux and Windows that installs, starts and removes the app with the platform's own tools.

#### Scenario: Linux package
- **GIVEN** an empty container of a supported distribution
- **WHEN** the `.deb` or `.rpm` is installed and removed again
- **THEN** the app starts after the first step, and nothing of it but the user's own files is left after the second

#### Scenario: Experimental platform
- **WHEN** the Windows installer is built
- **THEN** its file name and the app's window title say that it is experimental

#### Scenario: Installers are not published by CI
- **WHEN** the installer workflow's settings are checked
- **THEN** it runs only for a release tag or by hand, and has no right to write to the repository

### Requirement: Update check by choice
The app SHALL look for a new version only if the user agreed, and SHALL never install one by itself.

#### Scenario: User agreed
- **GIVEN** the consent for update checks is on
- **WHEN** a newer version exists
- **THEN** the app shows its number and a link

#### Scenario: Check by hand
- **GIVEN** the consent for update checks is off
- **WHEN** the user presses the button to check now
- **THEN** one check is made, and the consent stays off

#### Scenario: What is sent
- **WHEN** the app checks for a new version
- **THEN** the request has no version, platform, ID or other detail about the user

### Requirement: Released by a person
A release SHALL only be published by the owner.

#### Scenario: Prepare a release
- **WHEN** the release script has checked everything
- **THEN** it prints the commands to publish and does not run them

#### Scenario: Failed checks
- **GIVEN** a commit whose checks have not passed
- **WHEN** a release is prepared
- **THEN** it is refused
