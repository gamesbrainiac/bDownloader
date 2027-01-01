@transfers
Feature: Several connections
  A download uses up to the set number of connections if the server supports ranges.

  Scenario: Four connections
    Given a server that supports ranges, and a limit of 4 connections
    When a 100 MiB file is downloaded
    Then 4 connections are used, and the file is identical to the server's

  Scenario: Ranges not supported
    Given a server that answers a range request with the whole file
    When the file is downloaded
    Then one connection is used, and the file is identical to the server's

  Scenario: Small file
    Given a limit of 4 connections
    When a 500 KiB file is downloaded
    Then one connection is used

  Scenario: Slow connection is helped
    Given 2 connections, one of which has finished its segment
    When the other still has 20 MiB to go
    Then the free connection takes half of it

  Scenario: Server refuses extra connections
    Given a server that answers 429 to the third connection
    When the file is downloaded
    Then the rest is downloaded with 2 connections, and the file is identical to the server's
