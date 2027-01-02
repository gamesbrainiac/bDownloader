@transfers
Feature: Files are marked as from the internet
  The system warns before it opens a program from the internet. The mark holds no link and no server.

  Scenario: Finished file is marked
    When a download finishes
    Then its file was marked as from the internet before it got its name
