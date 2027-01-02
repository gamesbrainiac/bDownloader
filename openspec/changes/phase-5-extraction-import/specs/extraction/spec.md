## ADDED Requirements

### Requirement: Automatic unpacking
An archive SHALL be unpacked when all its parts are finished, if the user has not turned that off.

#### Scenario: Single archive
- **WHEN** `a.zip` is finished
- **THEN** its files are in the chosen folder

#### Scenario: Archive in parts
- **GIVEN** `film.part1.rar` to `film.part3.rar`
- **WHEN** the last part is finished
- **THEN** the archive is unpacked once

#### Scenario: A part is missing
- **GIVEN** an archive in three parts whose second part failed
- **WHEN** the first and the third part are finished
- **THEN** nothing is unpacked, and the package names the missing part

#### Scenario: Archives are kept
- **GIVEN** a new installation
- **WHEN** an archive was unpacked
- **THEN** the archive is kept, unless the user chose to delete it

#### Scenario: Damaged archive
- **WHEN** an archive is damaged
- **THEN** unpacking fails with `damaged`, no half-written files are left, and the archive is kept

#### Scenario: 7-Zip is missing
- **GIVEN** a device without 7-Zip
- **WHEN** a RAR archive is finished
- **THEN** the package says that 7-Zip is needed and how to install it

### Requirement: Passwords
The app SHALL try the package's password and the user's list before it asks.

#### Scenario: Password from the list
- **GIVEN** a password list that has the right one
- **WHEN** a protected archive is finished
- **THEN** it is unpacked without a question

#### Scenario: No password fits
- **WHEN** no known password fits
- **THEN** the user is asked, and other packages go on

#### Scenario: Archive waits for its password
- **GIVEN** an archive that no known password fits
- **WHEN** the app is opened again
- **THEN** 7-Zip does not unpack the archive again
- **AND** the user still sees that it needs a password

#### Scenario: Password is added later
- **GIVEN** an archive that no known password fits
- **WHEN** the user adds its password
- **THEN** the archive is unpacked

#### Scenario: Password is not visible to others
- **WHEN** 7-Zip runs with a password
- **THEN** 7-Zip gets the password on its standard input, and not in its command line

### Requirement: Harmful archives
An archive SHALL NOT write outside its folder or fill the disk.

#### Scenario: Path that leaves the folder
- **GIVEN** an archive with the file `../../evil.sh`
- **WHEN** it is unpacked
- **THEN** it is refused, and nothing is written outside the folder

#### Scenario: Link that leaves the folder
- **GIVEN** a system file `/etc/passwd`
- **AND** an archive with a link to `/etc` and a file inside that link
- **WHEN** it is unpacked
- **THEN** it is refused, and nothing is written outside the folder

#### Scenario: Archive that grows too much
- **GIVEN** a 1 MiB archive of a file of 100 GiB
- **WHEN** it is unpacked
- **THEN** it stops at the limit, and the user can choose to go on

### Requirement: Unpacked files keep the mark of the internet
Where the system marks files as from the internet, unpacked files SHALL get the mark of their archive.

#### Scenario: Files of a marked archive
- **WHEN** an archive from the internet is unpacked
- **THEN** each of its files got the archive's mark before it came into the user's folder
