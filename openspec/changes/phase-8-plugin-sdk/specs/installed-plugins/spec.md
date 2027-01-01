## ADDED Requirements

### Requirement: Adding a plugin
A plugin from a file SHALL be used only after the user has seen what it may contact and has agreed.

#### Scenario: Plugin from a file
- **GIVEN** a plugin file for `videos.test`
- **WHEN** the user chooses the file
- **THEN** its name, version, author and the host `videos.test` are shown
- **AND** a link of `videos.test` is still a direct link

#### Scenario: User agrees
- **GIVEN** a plugin file for `videos.test` whose details are shown
- **WHEN** the user agrees
- **THEN** the plugin handles links of `videos.test`, also after a restart

#### Scenario: User declines
- **GIVEN** a plugin file for `videos.test` whose details are shown
- **WHEN** the user declines
- **THEN** nothing of the plugin is saved

#### Scenario: File is not a plugin
- **WHEN** the user chooses a file that is damaged or is not a plugin
- **THEN** it is refused with `not a bDownloader plugin`, and nothing is saved

#### Scenario: Plugin needs a newer app
- **WHEN** the user chooses a plugin made with a newer SDK than the app has
- **THEN** it is refused with `needs a newer bDownloader`

#### Scenario: Hosts that are too broad
- **WHEN** the user chooses a plugin that declares `*`, `com` or `192.168.1.1`
- **THEN** it is refused, and the message names that host

### Requirement: Same limits as built-in plugins
An installed plugin SHALL have no access to files, network, processes or credentials, and SHALL NOT stop the app.

#### Scenario: Plugin that asks the system for files
- **WHEN** the user chooses a plugin file that imports a function to open files
- **THEN** it is refused with `asks for access that plugins do not get`

#### Scenario: Installed plugin and an undeclared host
- **GIVEN** an installed plugin that declares `videos.test`
- **WHEN** it asks the app for a page of `tracker.test`
- **THEN** no request is sent, and the link fails with `plugin error`

#### Scenario: Installed plugin and a password
- **GIVEN** an installed plugin with an account
- **WHEN** it signs in
- **THEN** `videos.test` gets the password, and the plugin gets `(secret)` in its place

#### Scenario: Installed plugin in an endless loop
- **GIVEN** an installed plugin that never answers
- **WHEN** the app works on its link and on another download
- **THEN** its link fails with `plugin error` after 5 seconds, and the other download goes on

#### Scenario: Installed plugin that fills the memory
- **GIVEN** an installed plugin that asks for more and more memory
- **WHEN** the app works on its link and on another download
- **THEN** its link fails with `plugin error`, and the other download goes on

#### Scenario: Plugin file was changed
- **GIVEN** an installed plugin
- **WHEN** its saved file is changed and the app starts
- **THEN** the plugin is not run, and the user is told that its file has changed

### Requirement: Managing plugins
The user SHALL control which plugins are used, and the app SHALL never fetch one by itself.

#### Scenario: Update with another host
- **GIVEN** an installed plugin for `videos.test`
- **WHEN** the user chooses a newer version that also declares `cdn-videos.test`
- **THEN** `cdn-videos.test` is shown as new, and the old version is used until the user agrees

#### Scenario: File with another author
- **GIVEN** an installed plugin for `videos.test` by `Ann`
- **WHEN** the user chooses a newer version by `Mallory`
- **THEN** the app says that it replaces the plugin by `Ann` with a file by `Mallory`, and shows all its hosts again

#### Scenario: Agreeing to a file with another author
- **GIVEN** an installed plugin with an account
- **WHEN** the user agrees to a newer version by `Mallory`
- **THEN** the file by `Mallory` is used, and the account and its credentials are deleted

#### Scenario: Same host as a built-in plugin
- **GIVEN** a built-in plugin for `fakehost.test`
- **WHEN** the user adds a plugin that also declares `fakehost.test`
- **THEN** the user is asked which of the two to use, and only that one handles its links

#### Scenario: Turning a plugin off
- **GIVEN** an installed plugin for `videos.test`
- **WHEN** the user turns it off
- **THEN** links of `videos.test` are treated as direct links

#### Scenario: Removing a plugin
- **GIVEN** an installed plugin with an account
- **WHEN** the user removes the plugin
- **THEN** its file and the credentials of its account are deleted

#### Scenario: No plugin is fetched
- **GIVEN** an installed plugin
- **WHEN** the app starts and stays idle
- **THEN** no request is made
