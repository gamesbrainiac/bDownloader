# Adding plugin files

A plugin teaches bDownloader another site. It is a file that someone gives you or that you find on the web. bDownloader never fetches one by itself, and there is no shop for them.

**On Windows** plugin files are an experiment, like the whole app there. We tried them on a test server with Windows Server 2025, and not on a PC with Windows 10 or 11.

## Add one

1. Open **Plugins** and press **Add a plugin**.
2. Give the path of the file, and press **Read file**. Nothing is saved yet.
3. Look at the name, the version, the author and above all the **hosts**: the plugin may contact these and no others.
4. Press **Agree and add**, or **Cancel**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../findings/ui/views/plugins-dark.png">
  <img alt="The list of added plugins, with a message about a changed file and a choice between two plugins" src="../findings/ui/views/plugins-light.png" width="720">
</picture>

## Is it safe?

A plugin cannot open your files, start programs or contact hosts that it did not name. Your password goes to the site, and the plugin does not see it.

But **nobody has checked who wrote it.** The name of the author is only what the file says. A plugin decides which file you get from its site, and its site sees what you download. So add only plugins from people you trust.

## Later

- **New version:** add the new file in the same way. If it wants to contact more hosts, they are marked as new, and the old version is used until you agree.
- **Two plugins for the same site:** the app asks which one to use.
- **Turn off** keeps the plugin, but does not use it.
- **Remove** deletes its file, and what you signed in to its accounts with.
- **file has changed, not used:** something changed the saved file. Remove the plugin, and add it again from a file that you trust.

## If it is refused

| Message | What to do |
|---|---|
| **not a bDownloader plugin** | The file is damaged, or something else. Get it again. |
| **needs a newer bDownloader** | Update bDownloader. |
| **asks for access that plugins do not get** | Do not use it. |

If a download fails with **plugin out of date**, the site has probably changed. Ask the plugin's author for a new version.

## Write your own

See [the documentation for authors](../plugins/tutorial.md).
