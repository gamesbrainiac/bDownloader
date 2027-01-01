@transfers
Feature: The user's own network
  The app downloads from an address in a private network, such as a NAS, only if the user added that
  link by hand.

  Scenario: Link to the user's own server
    When the user adds `https://192.168.1.20/film.bin`, a file in their own network
    Then the file from that private address is downloaded

  Scenario: Redirect into the user's network
    When a server on the internet redirects a download to an address in the user's network
    Then the download fails, and nothing is sent to that address
