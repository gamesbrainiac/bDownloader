# A sample of curl's vulnerability list (curl/curl-www, docs/vuln.pm), for the tests. Fetched 2027-01-01.
# page|first vulnerable|last vulnerable|name|CVE|announced|reported|CWE|award|area|C-issue|tool/lib|severity|issue
@vuln = (
    "CVE-2026-125700.html|8.3.0|8.23.0|borrowed header list duphandle UAF|CVE-2026-125700|20261209|20261125|CWE-416: Use After Free|0|MIME|USE_AFTER_FREE|lib|low|https://github.com/curl/curl/issues/24144",
    "CVE-2026-111954.html|8.7.0|8.23.0|upload reader failed redirect UAF|CVE-2026-111954|20261209|20261017|CWE-416: Use After Free|0|upload|USE_AFTER_FREE|both|medium|https://hackerone.com/reports/4123190",
    "CVE-2026-92392.html|8.12.0|8.22.0|HTTP/2 upload Use-After-Free|CVE-2026-92392|20261014|20260915|CWE-416: Use After Free|0|HTTP/2|USE_AFTER_FREE|both|high|https://hackerone.com/reports/4030333",
    "CVE-2026-92391.html|7.56.0|8.22.0|curl_mime_free stack overflow by recursion|CVE-2026-92391|20261014|20260912|CWE-674: Uncontrolled Recursion|0|mime|-|lib|low|https://hackerone.com/reports/4024222",
    "CVE-2026-92390.html|7.20.0|8.22.0|-J no-clobber guarantee bypassed with 103 early hints|CVE-2026-92390|20261014|20260912|CWE-73: External Control of File Name or Path|0|tool|-|tool|low|https://hackerone.com/reports/4023192",
    "CVE-2000-0973.html|6.0|7.4|FTP Server Response Buffer Overflow|CVE-2000-0973|20001013||CWE-121: Stack-based Buffer Overflow|0|FTP|OVERFLOW|both|critical",
    );
