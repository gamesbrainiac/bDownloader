@transfers
Feature: Backend choice
  Transfers use pure Blood. They use libcurl only through a proxy, or if the server has no TLS 1.3 or
  refuses the TLS 1.3 handshake before it shows a certificate.

  Scenario: Modern server
    Given a server with TLS 1.3
    When a file is downloaded
    Then libcurl is not used

  Scenario: Server with TLS 1.2 only
    Given a server with TLS 1.2 only
    When a file is downloaded
    Then libcurl is used, and the file is identical to the server's

  Scenario: Server refuses without a clear reason
    Given a server with TLS 1.2 only that answers with a general handshake failure
    When a file is downloaded
    Then libcurl is used, and the file is identical to the server's

  Scenario: Server with TLS 1.1 only
    Given a server with TLS 1.1 only
    When a file is requested
    Then the download fails with `connection is not secure enough`

  Scenario: Bad certificate
    Given a TLS 1.3 server with an expired certificate
    When a file is requested
    Then the download fails with `certificate`, and libcurl is not tried

  Scenario: HTTP proxy
    Given an HTTP proxy for all hosts
    When a file is downloaded
    Then libcurl is used, and every connection goes to the proxy

  Scenario: SOCKS proxy resolves names
    Given a SOCKS5 proxy
    When a file is downloaded
    Then the proxy resolves the host name, and this device does not look it up

  Scenario: Proxy is set during a download
    When the user sets a proxy while a file is downloaded without one
    Then the download goes on through the proxy at once, and no later request goes another way
    And the finished file is identical to the server's

  Scenario: Proxy is down
    Given a proxy that refuses connections
    When a file is requested
    Then the download fails with `proxy`, and no direct connection is made
