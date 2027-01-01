@queue
Feature: Removal
  The user can remove single downloads, packages and all finished downloads from the list.
  Removing never deletes a finished file.

  Scenario: Running download is removed
    Given a running download
    When the user removes it
    Then its connections end
    And it is no longer in the list
    And its `.part` file is deleted

  Scenario: Finished download is removed
    Given a finished download
    When the user removes it
    Then it is no longer in the list
    And the finished file is still in its folder, with all its bytes

  Scenario: Last download of a package
    Given a package with one download, and another package
    When the user removes that download
    Then the package is no longer in the list

  Scenario: Finished downloads are cleared
    Given a finished, a failed and a waiting download
    When the user clears the finished ones
    Then the failed and the waiting download are still in the list
    And the finished one is not

  Scenario: Removed stays removed
    Given a download that was removed
    When the app is started again
    Then it is not in the list
