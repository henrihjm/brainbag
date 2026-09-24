# PSScriptAnalyzer settings for the brainbag setup kit.
# CI usage: Invoke-ScriptAnalyzer -Path ./install.ps1 -Settings ./PSScriptAnalyzerSettings.psd1
@{
    ExcludeRules = @(
        # install.ps1 is a console installer: host output is the product, the
        # same role install.sh's echo/heredocs play. Write-Host keeps that
        # output out of the pipeline instead of mixing it with native command
        # output.
        'PSAvoidUsingWriteHost',

        # The uv bootstrap is the vendor-documented one-liner
        # (irm https://astral.sh/uv/install.ps1 | iex). Deviating from it
        # would fork the documented install path for no added safety: the
        # script is fetched over TLS from astral.sh, the same source the bash
        # installer pipes to sh.
        'PSAvoidUsingInvokeExpression'
    )
}
