param(
    [int]$Port = 8080,
    [switch]$ListenOnLan
)

$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$publicRoot = Join-Path $projectRoot "public"
$dataDirectory = Join-Path $projectRoot "data"
$dataFile = Join-Path $dataDirectory "app-data.json"
$exampleDataFile = Join-Path $dataDirectory "app-data.example.json"

if (-not (Test-Path -LiteralPath $dataFile)) {
    if (-not (Test-Path -LiteralPath $exampleDataFile)) {
        throw "The sample data file is missing: $exampleDataFile"
    }

    New-Item -ItemType Directory -Path $dataDirectory -Force | Out-Null
    Copy-Item -LiteralPath $exampleDataFile -Destination $dataFile
}

function Normalize-Contacts($contacts) {
    $seen = @{}
    $normalized = @()

    foreach ($contact in @($contacts)) {
        if ($null -eq $contact) {
            continue
        }

        $digits = Get-NormalizedPhone -Phone ([string]$contact.phone)
        if ($digits.Length -lt 7 -or $digits.Length -gt 15) {
            continue
        }

        if (-not $seen.ContainsKey($digits)) {
            $seen[$digits] = $true
            $normalized += @{
                name = ([string]$contact.name).Trim()
                phone = ([string]$contact.phone).Trim()
            }
        }

        if ($normalized.Count -ge 4) {
            break
        }
    }

    return @($normalized)
}

function Get-NormalizedPhone([string]$Phone) {
    $digits = $Phone -replace "\D", ""
    if ($digits.Length -eq 10) {
        $digits = "91$digits"
    } elseif ($digits.Length -eq 11 -and $digits.StartsWith("0")) {
        $digits = "91$($digits.Substring(1))"
    }

    return $digits
}

function Get-DataStore {
    $data = Get-Content -LiteralPath $dataFile -Raw | ConvertFrom-Json

    if ($null -eq $data.contacts) {
        if ($null -ne $data.contact) {
            $data.contacts = @($data.contact)
            $data.PSObject.Properties.Remove("contact")
        } else {
            $data.contacts = @()
        }
    } elseif ($data.contacts -isnot [System.Array]) {
        $data.contacts = @($data.contacts)
    } else {
        $data.contacts = @($data.contacts)
    }
    $data.contacts = Normalize-Contacts -contacts $data.contacts

    if ($null -eq $data.alerts) {
        $data.alerts = @()
    } elseif ($data.alerts -isnot [System.Array]) {
        $data.alerts = @($data.alerts)
    } else {
        $data.alerts = @($data.alerts)
    }

    return $data
}

function Save-DataStore($data) {
    $json = $data | ConvertTo-Json -Depth 8
    $temporaryFile = "$dataFile.tmp"
    Set-Content -LiteralPath $temporaryFile -Value $json -Encoding UTF8
    Move-Item -LiteralPath $temporaryFile -Destination $dataFile -Force
}

function Get-ContentType([string]$Path) {
    switch ([System.IO.Path]::GetExtension($Path).ToLowerInvariant()) {
        ".html" { "text/html; charset=utf-8" }
        ".css" { "text/css; charset=utf-8" }
        ".js" { "application/javascript; charset=utf-8" }
        ".json" { "application/json; charset=utf-8" }
        ".png" { "image/png" }
        ".webmanifest" { "application/manifest+json; charset=utf-8" }
        default { "application/octet-stream" }
    }
}

function ConvertTo-BodyBytes($payload, [string]$contentType) {
    if ($contentType -like "application/json*") {
        $text = $payload | ConvertTo-Json -Depth 8
        return [System.Text.Encoding]::UTF8.GetBytes($text)
    }

    if ($payload -is [byte[]]) {
        return $payload
    }

    return [System.Text.Encoding]::UTF8.GetBytes([string]$payload)
}

function Send-Response {
    param(
        [Parameter(Mandatory = $true)]$Stream,
        [int]$StatusCode = 200,
        [string]$StatusText = "OK",
        [string]$ContentType = "application/json; charset=utf-8",
        $Payload = ""
    )

    $bodyBytes = ConvertTo-BodyBytes -payload $Payload -contentType $ContentType
    $headerText = "HTTP/1.1 $StatusCode $StatusText`r`nContent-Type: $ContentType`r`nContent-Length: $($bodyBytes.Length)`r`nCache-Control: no-store`r`nX-Content-Type-Options: nosniff`r`nReferrer-Policy: no-referrer`r`nConnection: close`r`n`r`n"
    $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($headerText)
    $Stream.Write($headerBytes, 0, $headerBytes.Length)
    if ($bodyBytes.Length -gt 0) {
        $Stream.Write($bodyBytes, 0, $bodyBytes.Length)
    }
    $Stream.Flush()
}

function Read-Request {
    param([Parameter(Mandatory = $true)]$Client) 

    $stream = $Client.GetStream()
    $headerBytes = [System.Collections.Generic.List[byte]]::new()
    while ($headerBytes.Count -lt 65536) {
        $nextByte = $stream.ReadByte()
        if ($nextByte -lt 0) {
            return $null
        }

        $headerBytes.Add([byte]$nextByte)
        $count = $headerBytes.Count
        if ($count -ge 4 -and $headerBytes[$count - 4] -eq 13 -and $headerBytes[$count - 3] -eq 10 -and $headerBytes[$count - 2] -eq 13 -and $headerBytes[$count - 1] -eq 10) {
            break
        }
    }

    if ($headerBytes.Count -ge 65536) {
        throw "Request headers exceed the 64 KB limit."
    }

    $headerText = [System.Text.Encoding]::ASCII.GetString($headerBytes.ToArray(), 0, $headerBytes.Count - 4)
    $headerLines = @($headerText -split "`r`n")
    $parts = $headerLines[0].Split(" ")
    if ($parts.Count -lt 2) {
        throw "Invalid HTTP request line."
    }

    $headers = @{}
    for ($lineIndex = 1; $lineIndex -lt $headerLines.Count; $lineIndex++) {
        $line = $headerLines[$lineIndex]
        $separator = $line.IndexOf(":")
        if ($separator -gt 0) {
            $name = $line.Substring(0, $separator).Trim().ToLowerInvariant()
            $value = $line.Substring($separator + 1).Trim()
            $headers[$name] = $value
        }
    }

    $body = ""
    if ($headers.ContainsKey("content-length")) {
        $length = 0
        if (-not [int]::TryParse([string]$headers["content-length"], [ref]$length)) {
            throw "Invalid Content-Length header."
        }
        if ($length -lt 0 -or $length -gt 16384) {
            throw "Request body exceeds the 16 KB limit."
        }

        if ($length -gt 0) {
            $bodyBytes = New-Object byte[] $length
            $offset = 0
            while ($offset -lt $length) {
                $read = $stream.Read($bodyBytes, $offset, $length - $offset)
                if ($read -le 0) {
                    throw "Request ended before the body was complete."
                }
                $offset += $read
            }
            $body = [System.Text.Encoding]::UTF8.GetString($bodyBytes)
        }
    }

    return @{
        Stream = $stream
        Method = $parts[0].ToUpperInvariant()
        Path = $parts[1]
        Headers = $headers
        Body = $body
    }
}

function Parse-JsonBody([string]$Body) {
    if ([string]::IsNullOrWhiteSpace($Body)) {
        return @{}
    }

    return $Body | ConvertFrom-Json
}

function Get-StatusPayload {
    @{
        ok = $true
        app = "Sudarshana"
        timestamp = [DateTime]::UtcNow.ToString("o")
    }
}

function Handle-ApiRequest($request, [string]$path) {
    switch ($path) {
        "/api/health" {
            Send-Response -Stream $request.Stream -Payload (Get-StatusPayload)
            return $true
        }
        "/api/config" {
            if ($request.Method -ne "GET") {
                Send-Response -Stream $request.Stream -StatusCode 405 -StatusText "Method Not Allowed" -Payload @{ error = "Method not allowed." }
                return $true
            }

            Send-Response -Stream $request.Stream -Payload (Get-DataStore)
            return $true
        }
        "/api/contact" {
            $data = Get-DataStore

            if ($request.Method -eq "PUT") {
                $body = Parse-JsonBody -Body $request.Body
                if ([string]::IsNullOrWhiteSpace($body.name) -or [string]::IsNullOrWhiteSpace($body.phone)) {
                    Send-Response -Stream $request.Stream -StatusCode 400 -StatusText "Bad Request" -Payload @{ error = "Name and phone are required." }
                    return $true
                }

                $contactName = ([string]$body.name).Trim()
                if ($contactName.Length -gt 64) {
                    Send-Response -Stream $request.Stream -StatusCode 400 -StatusText "Bad Request" -Payload @{ error = "Contact names must be 64 characters or fewer." }
                    return $true
                }

                $normalizedPhone = Get-NormalizedPhone -Phone ([string]$body.phone)
            if ($normalizedPhone.Length -lt 7 -or $normalizedPhone.Length -gt 15) {
                    Send-Response -Stream $request.Stream -StatusCode 400 -StatusText "Bad Request" -Payload @{ error = "A valid phone number is required." }
                    return $true
                }

                $existingContacts = @($data.contacts)
                if (($existingContacts | Where-Object { (Get-NormalizedPhone -Phone ([string]$_.phone)) -eq $normalizedPhone }).Count -gt 0) {
                    Send-Response -Stream $request.Stream -StatusCode 409 -StatusText "Conflict" -Payload @{ error = "This contact is already saved."; contacts = $existingContacts }
                    return $true
                }

                if ($existingContacts.Count -ge 4) {
                    Send-Response -Stream $request.Stream -StatusCode 400 -StatusText "Bad Request" -Payload @{ error = "You can save up to 4 emergency contacts only."; contacts = $existingContacts }
                    return $true
                }

                $newContact = @{
                    name = $contactName
                    phone = $body.phone.Trim()
                }
                $data.contacts = @($existingContacts + @($newContact))
                Save-DataStore -data $data
                Send-Response -Stream $request.Stream -Payload @{ message = "Contact saved."; contacts = $data.contacts }
                return $true
            }

            if ($request.Method -eq "DELETE") {
                $body = Parse-JsonBody -Body $request.Body
                if ([string]::IsNullOrWhiteSpace($body.phone)) {
                    Send-Response -Stream $request.Stream -StatusCode 400 -StatusText "Bad Request" -Payload @{ error = "Phone number is required to remove a contact."; contacts = $data.contacts }
                    return $true
                }

                $normalizedPhone = Get-NormalizedPhone -Phone ([string]$body.phone)
                $data.contacts = @($data.contacts | Where-Object { (Get-NormalizedPhone -Phone ([string]$_.phone)) -ne $normalizedPhone })
                Save-DataStore -data $data
                Send-Response -Stream $request.Stream -Payload @{ message = "Contact removed."; contacts = $data.contacts }
                return $true
            }

            Send-Response -Stream $request.Stream -StatusCode 405 -StatusText "Method Not Allowed" -Payload @{ error = "Method not allowed." }
            return $true
        }
        "/api/location" {
            if ($request.Method -ne "POST") {
                Send-Response -Stream $request.Stream -StatusCode 405 -StatusText "Method Not Allowed" -Payload @{ error = "Method not allowed." }
                return $true
            }

            $body = Parse-JsonBody -Body $request.Body
            if ($null -eq $body.latitude -or $null -eq $body.longitude) {
                Send-Response -Stream $request.Stream -StatusCode 400 -StatusText "Bad Request" -Payload @{ error = "Latitude and longitude are required." }
                return $true
            }

            $latitudeValue = 0.0
            $longitudeValue = 0.0
            if (-not [double]::TryParse([string]$body.latitude, [ref]$latitudeValue) -or -not [double]::TryParse([string]$body.longitude, [ref]$longitudeValue)) {
                Send-Response -Stream $request.Stream -StatusCode 400 -StatusText "Bad Request" -Payload @{ error = "Latitude and longitude must be valid numbers." }
                return $true
            }

            if ($latitudeValue -lt -90 -or $latitudeValue -gt 90 -or $longitudeValue -lt -180 -or $longitudeValue -gt 180) {
                Send-Response -Stream $request.Stream -StatusCode 400 -StatusText "Bad Request" -Payload @{ error = "Latitude or longitude is outside the valid range." }
                return $true
            }

            $data = Get-DataStore
            $data.latestLocation = @{
                latitude = $latitudeValue
                longitude = $longitudeValue
                updatedAt = [DateTime]::UtcNow.ToString("o")
            }
            Save-DataStore -data $data
            Send-Response -Stream $request.Stream -Payload @{ message = "Location saved."; location = $data.latestLocation }
            return $true
        }
        "/api/sos" {
            if ($request.Method -ne "POST") {
                Send-Response -Stream $request.Stream -StatusCode 405 -StatusText "Method Not Allowed" -Payload @{ error = "Method not allowed." }
                return $true
            }

            $body = Parse-JsonBody -Body $request.Body
            $data = Get-DataStore
            $alert = @{
                id = [Guid]::NewGuid().ToString()
                timestamp = [DateTime]::UtcNow.ToString("o")
                source = if ($body.source) { $body.source } else { "manual" }
                location = if ($body.location) { $body.location } else { $data.latestLocation }
            }

            $currentAlerts = @()
            if ($data.alerts) {
                $currentAlerts = @($data.alerts)
            }

            $data.alerts = @((@($alert) + $currentAlerts | Select-Object -First 25))
            Save-DataStore -data $data
            Send-Response -Stream $request.Stream -Payload @{
                message = "SOS saved."
                alert = $alert
                contacts = $data.contacts
                totalAlerts = @($data.alerts).Count
            }
            return $true
        }
        default {
            return $false
        }
    }
}

function Handle-StaticRequest($request, [string]$path) {
    $decodedPath = [System.Uri]::UnescapeDataString($path)
    $routePath = if ($decodedPath -eq "/") { "/index.html" } else { $decodedPath }
    $relativePath = $routePath.TrimStart("/").Replace("/", "\")
    $fullPath = [System.IO.Path]::GetFullPath((Join-Path $publicRoot $relativePath))
    $publicRootPrefix = [System.IO.Path]::GetFullPath($publicRoot).TrimEnd([char[]]@('\', '/')) + [System.IO.Path]::DirectorySeparatorChar

    if (-not $fullPath.StartsWith($publicRootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        Send-Response -Stream $request.Stream -StatusCode 403 -StatusText "Forbidden" -ContentType "text/plain; charset=utf-8" -Payload "Forbidden"
        return
    }

    if (-not (Test-Path -LiteralPath $fullPath) -or (Get-Item -LiteralPath $fullPath).PSIsContainer) {
        Send-Response -Stream $request.Stream -StatusCode 404 -StatusText "Not Found" -ContentType "text/plain; charset=utf-8" -Payload "Not Found"
        return
    }

    $bytes = [System.IO.File]::ReadAllBytes($fullPath)
    Send-Response -Stream $request.Stream -ContentType (Get-ContentType -Path $fullPath) -Payload $bytes
}

$bindAddress = if ($ListenOnLan) { [System.Net.IPAddress]::Any } else { [System.Net.IPAddress]::Loopback }
$listener = [System.Net.Sockets.TcpListener]::new($bindAddress, $Port)
$listener.Start()

if ($ListenOnLan) {
    Write-Warning "LAN access is enabled without authentication. Only use this mode on a trusted private network."
    Write-Host "Sudarshana server is listening on all network interfaces at port $Port."
} else {
    Write-Host "Sudarshana server running at http://127.0.0.1:$Port"
}

try {
    while ($true) {
        $client = $listener.AcceptTcpClient()
        try {
            $request = Read-Request -Client $client
            if ($null -eq $request) {
                continue
            }

            $path = ($request.Path -split "\?")[0]
            $handled = Handle-ApiRequest -request $request -path $path
            if (-not $handled) {
                Handle-StaticRequest -request $request -path $path
            }
        } catch {
            try {
                $stream = $client.GetStream()
                Send-Response -Stream $stream -StatusCode 500 -StatusText "Server Error" -Payload @{ error = $_.Exception.Message }
            } catch {
            }
        } finally {
            $client.Close()
        }
    }
}
finally {
    $listener.Stop()
}
