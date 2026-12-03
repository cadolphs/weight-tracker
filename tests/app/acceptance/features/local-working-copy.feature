Feature: The record lives with the person
  ADR-016 (slice 1): the record and its trail are a working copy on the
  device, usable offline, exported and imported by hand as one document.
  Nothing the makers operate ever holds it, and the app says so.

  Background:
    Given the tracker is running with an empty record
    And today is Tuesday 21 July 2026

  @driving_port @real-io @US-001 @contract-shape:unbounded-preservation
  Scenario: A confirmed save survives a reload
    Given he has already logged 82.4 kg for today
    When the page is reloaded
    Then today holds exactly one entry of 82.4 kg
    And the recent list begins with "Tue 21 Jul — 82.4 kg"

  @driving_port @real-io @contract-shape:unbounded-preservation
  Scenario: The trail survives a reload with the record
    Given he has already logged 82.4 kg for today
    When the page is reloaded
    Then the KPI report still counts his entry

  @driving_port @real-io @US-013 @contract-shape:bounded-change
  Scenario: Persistent storage is asked for on the first save in this browser, even after an import
    Given he has imported a document holding 82.6 kg on 19 July 2026
    When he logs 82.4 kg for today
    Then the browser is asked to keep the record
    When he logs 82.6 kg on 20 July 2026
    And the page is reloaded
    And he logs 82.0 kg on 18 July 2026
    Then the browser is not asked again

  @driving_port @contract-shape:pure-function
  Scenario: The app says plainly where the record lives
    When he opens the entry screen
    Then he is told that the record lives only in this browser
    And nothing the makers operate holds it

  @driving_port @contract-shape:pure-function
  Scenario: Export hands him the whole document
    Given he has already logged 82.4 kg for today
    And he logged 82.6 kg on 19 July 2026
    When he exports the document
    Then the document holds both entries with their save stamps
    And the document carries the trail
    And the document names its format version

  @driving_port @contract-shape:bounded-change
  Scenario: Import on a new device restores the record
    Given a document exported from another device holding 82.6 kg on 19 July 2026
    When he imports that document
    Then 19 July 2026 holds exactly one entry of 82.6 kg
    And the trend line is the one the record has always told

  @driving_port @contract-shape:bounded-change
  Scenario: Import merges rather than replaces
    Given he has already logged 82.4 kg for today
    And a document exported from another device holding 82.6 kg on 19 July 2026
    When he imports that document
    Then today holds exactly one entry of 82.4 kg
    And 19 July 2026 holds exactly one entry of 82.6 kg

  @driving_port @contract-shape:bounded-change
  Scenario: On import, the later save wins the day
    Given he has already logged 82.4 kg for today
    And a document exported later from another device holding 82.1 kg for today
    When he imports that document
    Then today holds exactly one entry of 82.1 kg

  @driving_port @contract-shape:bounded-change
  Scenario: On import, an earlier save never overwrites a later one
    Given he has already logged 82.4 kg for today
    And a document exported earlier from another device holding 82.1 kg for today
    When he imports that document
    Then today holds exactly one entry of 82.4 kg

  @driving_port @contract-shape:unbounded-preservation
  Scenario: Importing the same document twice changes nothing the second time
    Given a document exported from another device holding 82.6 kg on 19 July 2026
    And he has imported that document
    When he imports that document again
    Then the record is exactly as before

  @driving_port @error @contract-shape:unbounded-preservation
  Scenario Outline: A document the app cannot trust is refused with nothing changed
    Given he has already logged 82.4 kg for today
    When he imports <file>
    Then the import is refused because <reason>
    And the record is exactly as before

    Examples:
      | file                                   | reason                                       |
      | a file that is not JSON                | the file is not a weight-tracker document    |
      | a JSON file that is not a document     | the file is not a weight-tracker document    |
      | a document from a newer format version | it was written by a newer version of the app |
      | a document with a damaged entry        | the document is damaged                      |

  @driving_port @contract-shape:pure-function
  Scenario: The settings view offers export, import and the KPI report
    When he opens the settings
    Then he can export the document
    And he can import a document
    And the KPI report is one tap away

  @driving_port @contract-shape:pure-function
  Scenario: The privacy and terms pages are in the bundle
    When he reads the privacy page
    Then it says nothing the makers operate holds his record
    When he reads the terms
    Then they say the app is free, is not medical advice and carries no warranty

  @driving_port @US-002 @contract-shape:pure-function
  Scenario: The manifest offers the raster icons an install prompt needs
    When the browser reads the app's manifest
    Then it names 192 px and 512 px PNG icons beside the SVG, one of them maskable
    And every icon it names is served

  @driving_port @contract-shape:pure-function
  Scenario: The page loads nothing from anyone but its own origin
    Given his weight has been falling for the last two weeks
    When he opens the entry screen
    Then every request the page makes goes to its own origin
    And the page pins that policy for scripts
