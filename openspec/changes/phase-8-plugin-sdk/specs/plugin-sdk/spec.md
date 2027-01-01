## ADDED Requirements

### Requirement: Writing a plugin
An author SHALL be able to start, test, check and build a plugin with the SDK and Blood alone, without the source of bDownloader.

#### Scenario: New plugin
- **WHEN** an author runs `bdownloader plugin new videos` in an empty folder
- **THEN** the folder `videos` has a plugin with a test
- **AND** the plugin builds, and its test passes without a network

#### Scenario: Name is taken
- **GIVEN** a folder `videos` with a file in it
- **WHEN** an author runs `bdownloader plugin new videos`
- **THEN** the command fails, and the folder is unchanged

#### Scenario: Test with written answers
- **GIVEN** a plugin test with written answers of a site
- **WHEN** the plugin asks for a page that has no written answer
- **THEN** the test fails and shows the request that the plugin made

#### Scenario: Checking a plugin file
- **GIVEN** a plugin file that declares `videos.test`
- **WHEN** an author runs `bdownloader plugin check` with it
- **THEN** the command shows its name, version, SDK version and hosts, and exits with 0

#### Scenario: Checking a file that would be refused
- **GIVEN** a plugin file that declares `*`
- **WHEN** an author runs `bdownloader plugin check` with it
- **THEN** the command gives the same reason as the app, and exits with 1

### Requirement: Complete documentation
The SDK's documentation SHALL cover everything that an author can use, and its examples SHALL work.

#### Scenario: Every public item is described
- **WHEN** the reference is made
- **THEN** every public type, function and field of the SDK is in it with a description

#### Scenario: Undescribed item
- **GIVEN** a public function of the SDK without a description
- **WHEN** the checks run
- **THEN** they fail and name the function

#### Scenario: Examples work
- **WHEN** the checks run
- **THEN** every code example of the tutorial and the guide is part of a package that builds and passes its tests

#### Scenario: Tutorial from start to end
- **GIVEN** a container with Blood and bDownloader, and nothing else of ours
- **WHEN** the commands of the tutorial are run in order
- **THEN** the finished plugin is installed and downloads a file from the fake host

### Requirement: Stable interface
A plugin file SHALL go on working in later versions of the app.

#### Scenario: Plugin of an earlier SDK
- **GIVEN** a plugin file that was built with the first released SDK
- **WHEN** the app uses it for a link
- **THEN** the file is downloaded
