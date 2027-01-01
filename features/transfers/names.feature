@transfers
Feature: Safe names and places
  A name from a server does not place a file outside the chosen folder or replace another file
  without the user's choice.

  Scenario: Name with a path
    Given a server that suggests the name `../../.ssh/config`
    When the file is saved
    Then it is in the chosen folder as `config`

  Scenario: Name already taken
    Given a folder that has `a.zip`
    When another `a.zip` is downloaded
    Then it is saved as `a (2).zip`, unless the user chose to replace or skip

  Scenario: Name from the header
    Given the header `Content-Disposition: attachment; filename*=UTF-8''caf%C3%A9.zip`
    When the file is saved
    Then its name is `café.zip`

  Scenario: Name that is too long
    Given a suggested name of 400 characters that ends in `.zip`
    When the file is saved
    Then its name fits the file system and still ends in `.zip`
