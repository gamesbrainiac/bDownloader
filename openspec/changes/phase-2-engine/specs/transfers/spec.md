## ADDED Requirements

### Requirement: Correct files
A finished download SHALL have exactly the bytes that the server offers, and SHALL only get its final name when it is complete.

#### Scenario: Simple download
- **GIVEN** a server with a 10 MiB file
- **WHEN** the download finishes
- **THEN** the file is identical to the server's, and no `.part` file is left

#### Scenario: Unfinished file is recognisable
- **WHEN** a download is half done
- **THEN** only `<name>.part` is in the folder

#### Scenario: Empty file
- **GIVEN** a server with an empty file
- **WHEN** the download finishes
- **THEN** an empty file with the right name exists

#### Scenario: Server sends too little
- **GIVEN** a server that closes the connection before the promised length
- **WHEN** all retries are used
- **THEN** the download has failed with `incomplete`, and the `.part` file is kept

#### Scenario: Unknown size
- **GIVEN** a server that does not say how long the file is
- **WHEN** the file is downloaded
- **THEN** one connection is used, and progress shows the bytes so far without a percentage

#### Scenario: Length not confirmed
- **GIVEN** a server that never says how long the file is
- **WHEN** the app downloads the file, and every byte arrives
- **THEN** it is finished
- **AND** the app says that its length was not confirmed

#### Scenario: Disk is full
- **WHEN** a write fails because the disk is full
- **THEN** the download pauses with `disk full`, and the data so far is kept

### Requirement: Several connections
A download SHALL use up to the set number of connections if the server supports ranges.

#### Scenario: Four connections
- **GIVEN** a server that supports ranges, and a limit of 4 connections
- **WHEN** a 100 MiB file is downloaded
- **THEN** 4 connections are used, and the file is identical to the server's

#### Scenario: Ranges not supported
- **GIVEN** a server that answers a range request with the whole file
- **WHEN** the file is downloaded
- **THEN** one connection is used, and the file is identical to the server's

#### Scenario: Small file
- **GIVEN** a limit of 4 connections
- **WHEN** a 500 KiB file is downloaded
- **THEN** one connection is used

#### Scenario: Slow connection is helped
- **GIVEN** 2 connections, one of which has finished its segment
- **WHEN** the other still has 20 MiB to go
- **THEN** the free connection takes half of it

#### Scenario: Server refuses extra connections
- **GIVEN** a server that answers 429 to the third connection
- **WHEN** the file is downloaded
- **THEN** the rest is downloaded with 2 connections, and the file is identical to the server's

### Requirement: A slow disk does not hold up the network
The app SHALL go on with a download while the disk flushes what was written before, until 128 MiB of it are written and not flushed. Then it SHALL wait for the disk. Only flushed bytes count as saved.

#### Scenario: Disk flushes slowly
- **GIVEN** a disk whose flush ends only when the app stops writing
- **WHEN** the app downloads a file of 40 MiB
- **THEN** all 40 MiB are written before the first flush ends

#### Scenario: Disk falls far behind
- **GIVEN** a disk whose flush ends only when the app stops writing
- **WHEN** the app downloads a file of 200 MiB
- **THEN** the app waits for the disk once 127 to 128 MiB are written and not flushed
- **AND** the app never counts a byte as saved before its flush has ended

### Requirement: Resume
A paused or interrupted download SHALL continue from its saved progress if the file on the server is unchanged.

#### Scenario: Pause and continue
- **GIVEN** a download that was paused at 60 MiB of 100 MiB
- **WHEN** it continues
- **THEN** at most 41 MiB more are requested, and the file is identical to the server's

#### Scenario: File changed on the server
- **GIVEN** a paused download
- **WHEN** it continues and the server's `ETag` is different
- **THEN** nothing old is mixed with new data, and the user is asked whether to start again

#### Scenario: Partial file changed on disk
- **GIVEN** a paused download whose `.part` file is now shorter than its progress
- **WHEN** it continues
- **THEN** the missing part is downloaded again

#### Scenario: Server cannot resume
- **GIVEN** a server without ranges
- **WHEN** the user pauses the download
- **THEN** the app first says that it will have to start again

### Requirement: Retries
Temporary failures SHALL be retried with growing waits, and permanent failures SHALL NOT be retried. If the server can resume, the count of retries SHALL start again after 8 MiB of progress, so that a long download survives many short interruptions.

#### Scenario: Connection lost
- **GIVEN** a connection that drops in the middle of a segment
- **WHEN** the engine retries
- **THEN** it continues from the last saved byte

#### Scenario: Server asks for a wait
- **GIVEN** an answer 503
- **AND** the answer has the header `Retry-After: 30`
- **WHEN** the engine retries
- **THEN** it waits 30 seconds first

#### Scenario: File not found
- **GIVEN** an answer 404
- **WHEN** the download starts
- **THEN** it fails at once with `not found`

#### Scenario: Retries run out
- **GIVEN** a limit of 5 retries
- **WHEN** a server keeps failing
- **THEN** the download fails after 5 retries and shows the last error

#### Scenario: Progress between interruptions
- **GIVEN** a limit of 5 retries
- **WHEN** the connection of an 80 MiB download drops 8 times, each after 9 MiB more
- **THEN** the download finishes, and the file is identical to the server's

### Requirement: Backend choice
Transfers SHALL use pure Blood. They SHALL use libcurl only through a proxy, or if the server has no TLS 1.3 or refuses the TLS 1.3 handshake before it shows a certificate.

#### Scenario: Modern server
- **GIVEN** a server with TLS 1.3
- **WHEN** a file is downloaded
- **THEN** libcurl is not used

#### Scenario: Server with TLS 1.2 only
- **GIVEN** a server with TLS 1.2 only
- **WHEN** a file is downloaded
- **THEN** libcurl is used, and the file is identical to the server's

#### Scenario: Server refuses without a clear reason
- **GIVEN** a server with TLS 1.2 only that answers with a general handshake failure
- **WHEN** a file is downloaded
- **THEN** libcurl is used, and the file is identical to the server's

#### Scenario: Server with TLS 1.1 only
- **GIVEN** a server with TLS 1.1 only
- **WHEN** a file is requested
- **THEN** the download fails with `connection is not secure enough`

#### Scenario: Bad certificate
- **GIVEN** a TLS 1.3 server with an expired certificate
- **WHEN** a file is requested
- **THEN** the download fails with `certificate`, and libcurl is not tried

#### Scenario: HTTP proxy
- **GIVEN** an HTTP proxy for all hosts
- **WHEN** a file is downloaded
- **THEN** libcurl is used, and every connection goes to the proxy

#### Scenario: SOCKS proxy resolves names
- **GIVEN** a SOCKS5 proxy
- **WHEN** a file is downloaded
- **THEN** the proxy resolves the host name, and this device does not look it up

#### Scenario: Proxy is set during a download
- **WHEN** the user sets a proxy while a file is downloaded without one
- **THEN** the download goes on through the proxy at once, and no later request goes another way
- **AND** the finished file is identical to the server's

#### Scenario: Proxy is down
- **GIVEN** a proxy that refuses connections
- **WHEN** a file is requested
- **THEN** the download fails with `proxy`, and no direct connection is made

### Requirement: Safe names and places
A name from a server SHALL NOT place a file outside the chosen folder or replace another file without the user's choice.

#### Scenario: Name with a path
- **GIVEN** a server that suggests the name `../../.ssh/config`
- **WHEN** the file is saved
- **THEN** it is in the chosen folder as `config`

#### Scenario: Name already taken
- **GIVEN** a folder that has `a.zip`
- **WHEN** another `a.zip` is downloaded
- **THEN** it is saved as `a (2).zip`, unless the user chose to replace or skip

#### Scenario: Name from the header
- **GIVEN** the header `Content-Disposition: attachment; filename*=UTF-8''caf%C3%A9.zip`
- **WHEN** the file is saved
- **THEN** its name is `café.zip`

#### Scenario: Name that is too long
- **GIVEN** a suggested name of 400 characters that ends in `.zip`
- **WHEN** the file is saved
- **THEN** its name fits the file system and still ends in `.zip`

### Requirement: Files are marked as from the internet
On macOS and Windows, the app SHALL mark every file that it downloads, so that the system warns before it opens a program from the internet. The mark SHALL NOT hold the link or the server. Linux has no such mark.

#### Scenario: Finished file is marked
- **WHEN** a download finishes
- **THEN** its file was marked as from the internet before it got its name

### Requirement: Checksums
If a checksum is known, the finished file SHALL be checked against it.

#### Scenario: Checksum fits
- **GIVEN** a link with the right SHA-256
- **WHEN** the download finishes
- **THEN** it is marked as checked

#### Scenario: Checksum does not fit
- **GIVEN** a link with another SHA-256
- **WHEN** the download finishes
- **THEN** it is marked `checksum failed`, and is not unpacked

### Requirement: The user's own network
The app SHALL download from an address in a private network, such as a NAS, only if the user added that link by hand. It SHALL refuse a redirect from a public address to a private one, and private addresses in links that a web page or a plugin gave.

#### Scenario: Link to the user's own server
- **WHEN** the user adds `https://192.168.1.20/film.bin`, a file in their own network
- **THEN** the file from that private address is downloaded

#### Scenario: Redirect into the user's network
- **WHEN** a server on the internet redirects a download to an address in the user's network
- **THEN** the download fails, and nothing is sent to that address
