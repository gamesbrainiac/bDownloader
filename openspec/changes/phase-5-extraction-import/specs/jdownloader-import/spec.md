## ADDED Requirements

### Requirement: Finding and reading
The app SHALL read a JDownloader folder without changing it.

#### Scenario: Usual place
- **GIVEN** JDownloader in its usual folder
- **WHEN** the import looks for a JDownloader folder
- **THEN** that folder is suggested

#### Scenario: Folder is not changed
- **WHEN** an import was done
- **THEN** every file in the JDownloader folder is as it was

#### Scenario: Not a JDownloader folder
- **WHEN** the user chooses another folder
- **THEN** the app says what it looked for and did not find

#### Scenario: JDownloader is running
- **GIVEN** a running JDownloader
- **WHEN** the user starts an import
- **THEN** the app asks to close it first, because its files may be incomplete

### Requirement: What is imported
The import SHALL take over the lists and the settings that bDownloader has too.

#### Scenario: Download list
- **GIVEN** a list with 2 packages and 5 links
- **WHEN** it is imported
- **THEN** both packages have the same names, folders, order and links

#### Scenario: Finished downloads
- **GIVEN** a finished download in the list
- **WHEN** it is imported
- **THEN** it is marked as finished and not downloaded again

#### Scenario: Half-finished download
- **GIVEN** a half-finished download
- **WHEN** it is imported
- **THEN** it starts again from the beginning, and the app says so before the import

#### Scenario: Nothing starts by itself
- **GIVEN** automatic start is on, and JDownloader has an unfinished download and a link in its link grabber
- **WHEN** they are imported
- **THEN** both wait in the list until the user starts them

#### Scenario: Settings
- **GIVEN** a download folder, a speed limit and a limit of 5 downloads at once
- **WHEN** they are imported
- **THEN** bDownloader has the same values

#### Scenario: Accounts
- **GIVEN** a JDownloader folder with an account file
- **WHEN** the import is shown
- **THEN** it says that accounts are not imported and have to be added again
- **AND** the account file was not opened

### Requirement: The user decides
Nothing SHALL be imported before the user has seen what would change and agreed.

#### Scenario: Preview
- **WHEN** a folder was read
- **THEN** the app shows the number of packages and links, the settings, and everything it cannot import

#### Scenario: Cancelled import
- **WHEN** the user cancels at the preview
- **THEN** bDownloader is as it was

#### Scenario: Damaged list
- **GIVEN** the newest list is damaged and an older one is not
- **WHEN** the import reads the JDownloader folder
- **THEN** the older one is used, and the preview says so

#### Scenario: Imported twice
- **GIVEN** a list that was imported before
- **WHEN** it is imported again
- **THEN** links that are already there are not added again

#### Scenario: Folder outside the download folder
- **GIVEN** a package that JDownloader saves in `/media/films/Made Up Film`, outside the download folder
- **WHEN** the import is shown
- **THEN** the preview lists the folder `/media/films/Made Up Film`

#### Scenario: Setting changed after the preview
- **GIVEN** a preview that would change the speed limit
- **AND** the user has changed the speed limit since
- **WHEN** the user agrees to the preview
- **THEN** the user's speed limit stays
- **AND** the result names the speed limit
