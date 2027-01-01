@link-grabber
Feature: Online check
  The grabber checks each link and shows its name, size and state before the download starts.

  Scenario: File is online
    Given a server with a 10 MiB file
    When its link is checked
    Then the grabber shows its name, 10 MiB and `online`

  Scenario: File is gone
    Given a server that answers 404
    When its link is checked
    Then the grabber shows `offline`

  Scenario: Check is not possible
    Given a server that does not answer
    When its link is checked
    Then the grabber shows `unknown`, and the download can still be started

  Scenario: Link leads to a web page
    Given a link without a plugin whose answer is an HTML page
    When it is checked
    Then the grabber says that it is a page and not a file
