## ADDED Requirements

### Requirement: Direct links from a service
With a working Real-Debrid, TorBox or Premiumize account, links to hosts that the service supports SHALL be downloaded through it. A link to a site that gives its files to everybody at a plain address SHALL NOT be sent to the service, also if the service lists that site.

#### Scenario: Link through Real-Debrid
- **GIVEN** a Real-Debrid account that supports `bighost.test`
- **WHEN** a link to `bighost.test` is downloaded
- **THEN** Real-Debrid gives the direct link, and the file is downloaded from there

#### Scenario: Link through TorBox
- **GIVEN** a TorBox account that supports `bighost.test`
- **WHEN** a link to `bighost.test` is downloaded
- **THEN** TorBox gives the direct link, and the file is downloaded from there

#### Scenario: Link through Premiumize
- **GIVEN** a Premiumize account that supports `bighost.test`
- **WHEN** a link to `bighost.test` is downloaded
- **THEN** Premiumize gives the direct link, and the file is downloaded from there

#### Scenario: File is not ready yet
- **GIVEN** a service that first has to fetch the file itself
- **WHEN** the link is downloaded
- **THEN** the app shows the service's progress and starts when the file is ready

#### Scenario: Unsupported host
- **GIVEN** a service that does not support `small.test`
- **WHEN** a link to `small.test` is downloaded
- **THEN** the link is not sent to the service

#### Scenario: Site that the app can download from itself
- **GIVEN** a TorBox account, and TorBox's list of hosts names `github.com`
- **WHEN** a link to `github.com` is downloaded
- **THEN** the file is downloaded from `github.com`, and TorBox does not get the link

### Requirement: The user's order
If several services or accounts can handle a link, the app SHALL use them in the order that the user set.

#### Scenario: First choice works
- **GIVEN** the order TorBox, then Real-Debrid
- **WHEN** both support a link
- **THEN** only TorBox gets the link

#### Scenario: First choice fails
- **GIVEN** the order TorBox, then Real-Debrid
- **WHEN** TorBox reports that the host is down
- **THEN** Real-Debrid is tried

#### Scenario: Account for the host itself
- **GIVEN** a premium account for the host and one for a service
- **WHEN** a link to that host is downloaded
- **THEN** the host's own account is used, unless the user set another order

### Requirement: Agreement to share links
The app SHALL say that a service sees the links sent to it, before its account is added.

#### Scenario: Notice before adding
- **WHEN** the user starts to add a service account
- **THEN** the app names the service and says that it will see links to supported hosts

#### Scenario: User does not agree
- **WHEN** the user cancels at the notice
- **THEN** no account is saved and nothing was sent

### Requirement: Service limits
The app SHALL keep to a service's limits and show them to the user.

#### Scenario: Too many requests
- **GIVEN** an account of one service
- **WHEN** the service answers that there were too many requests and names a wait of 30 seconds
- **THEN** the app sends it nothing for 30 seconds, and the download shows why it waits

#### Scenario: Too many requests without a wait time
- **GIVEN** an account of one service
- **WHEN** the service answers that there were too many requests and names no wait
- **THEN** the app sends it nothing for 60 seconds, and for twice as long after each repeat, up to 15 minutes

#### Scenario: Traffic used up
- **WHEN** a service reports that the account's traffic is used up
- **THEN** the next service in the order is used, or the download waits with that reason
