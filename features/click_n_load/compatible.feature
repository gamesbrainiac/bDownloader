@click-n-load
Feature: Compatible with existing pages

  Scenario: Page looks for the app
    When a page loads `http://127.0.0.1:9666/jdcheck.js`
    Then the script sets `jdownloader` to true

  Scenario: Plain links
    When a page posts two links to `/flash/add`
    Then both are in the grabber

  Scenario: Encrypted links
    Given links encrypted with the key `31323334353637383930393837363534`
    When a page posts them to `/flash/addcrypted2` with a function that returns that key
    Then the links are in the grabber

  Scenario: Package name and password
    When a page posts links with a package name and an archive password
    Then the package has that name, and the password is used for unpacking
