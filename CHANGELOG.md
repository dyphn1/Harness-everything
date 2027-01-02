# Changelog

All notable changes to this project are documented in this file.

## [1.37.0](https://github.com/dyphn1/Harness-everything/compare/v1.36.6...v1.37.0) (2027-01-02)

### Features

* **routing:** add a perf-change step with a measured improvement loop ([aa9eb6d](https://github.com/dyphn1/Harness-everything/commit/aa9eb6ddcf981eaf712d477d26bb09a38c7946db)), closes [#650](https://github.com/dyphn1/Harness-everything/issues/650)

### Bug Fixes

* detect Antigravity by session identifiers ([3444505](https://github.com/dyphn1/Harness-everything/commit/3444505b1258cb23228241f90e9d5318eb244054))
* **gate:** ask less about deletes, and keep the stash ids with every command ([80ab8ce](https://github.com/dyphn1/Harness-everything/commit/80ab8ce4613f5247872e2519244d38eb2c0ed8a1))
* **gate:** find a secrets file in every folder of the cache before a delete ([a6ccf82](https://github.com/dyphn1/Harness-everything/commit/a6ccf82c2f04ce30abeadae7e782ea7df6c76b78))
* **gate:** find secrets that are known by folder and name before a delete ([170fd40](https://github.com/dyphn1/Harness-everything/commit/170fd40626b93bf8bb388bd879c4653f485fc894))
* **gate:** keep working folders in the cache safe, and never stay silent about a stash ([26b2ef4](https://github.com/dyphn1/Harness-everything/commit/26b2ef4b82714da1a61c8afd5c3cfbe0aa55d133))
* **gate:** let git stash clear pass and give the agent the ids of the stashes ([1a15dcc](https://github.com/dyphn1/Harness-everything/commit/1a15dcc5b4c6617ff0d12b66bd8db42836f60394))
* **gate:** read git commands as git does to see what happens to a stash ([44aa81f](https://github.com/dyphn1/Harness-everything/commit/44aa81f51c995f2b5fa2e1d49b5a7ce7c8ef921d))
* **hooks:** leave every git config that is not plain to git ([d830337](https://github.com/dyphn1/Harness-everything/commit/d8303373a79e1b05186e7e3cb6dd0fb30c6fb891))

### Performance Improvements

* **hooks:** ask git once for the place of an event ([f839e0d](https://github.com/dyphn1/Harness-everything/commit/f839e0dc0ac79e078a0d0549255373cb0b492d9f))
* **hooks:** find the workspace of a session once for an event ([a2b2790](https://github.com/dyphn1/Harness-everything/commit/a2b27906f6e461f16cccc93f77c9ed6d4e2be5e3))
* **hooks:** let the size check read status and diff at the same time ([e1e0f7f](https://github.com/dyphn1/Harness-everything/commit/e1e0f7ff923f2cf30b02b933f3c0ec6ddaccb455))
* **hooks:** load no streams, crypto or child_process before they are needed ([5904d37](https://github.com/dyphn1/Harness-everything/commit/5904d3799f72f6751a9ecbfbfb70c496afe4b12b))
* **hooks:** load only the code that an event reads ([d83610a](https://github.com/dyphn1/Harness-everything/commit/d83610a7a11b5a59e21ccb9198d9bceb09b7d48a))
* **hooks:** load what judges a command only when a command is judged ([099a199](https://github.com/dyphn1/Harness-everything/commit/099a1994ba38451caa52fba1d2234c3c9ec21908))
* **hooks:** look for old state folders from a list ([f6e3611](https://github.com/dyphn1/Harness-everything/commit/f6e361118e5e42592eb0ab2b46e04cf4c141dd4c))
* **hooks:** read a command for the workflow reminder only when it can say something ([3f2942f](https://github.com/dyphn1/Harness-everything/commit/3f2942f368f1951d08ad495626a702b986d42a41))
* **hooks:** read where an ordinary repository is from its files ([b860059](https://github.com/dyphn1/Harness-everything/commit/b8600595bf102551e159ef2182482e9bc1373062))
* **hooks:** record an event without crypto, and look for stages before reading them ([9e3cd7f](https://github.com/dyphn1/Harness-everything/commit/9e3cd7ffe3e1ab283dd147789260788dde21eeb4))
* **hooks:** start no git to see that a plain command is no check ([d094346](https://github.com/dyphn1/Harness-everything/commit/d09434664dd555eba5d65f62804b53e45d0d124a))

## [1.36.6](https://github.com/dyphn1/Harness-everything/compare/v1.36.5...v1.36.6) (2027-01-01)

### Bug Fixes

* **experience:** deliver a lesson about a file when the shell writes that file ([d49614a](https://github.com/dyphn1/Harness-everything/commit/d49614a09e435207cc96f08de9bb8e4ba5291c92)), closes [#879](https://github.com/dyphn1/Harness-everything/issues/879)
* **experience:** read more sed and redirect forms, and test them on windows paths ([613bcc2](https://github.com/dyphn1/Harness-everything/commit/613bcc2bfda290ffa92072d8b6620e4ca6f2182f)), closes [#879](https://github.com/dyphn1/Harness-everything/issues/879)
* **experience:** tell the agent to open and run the tests that pin a skill text ([fb16d5f](https://github.com/dyphn1/Harness-everything/commit/fb16d5faed3175ff5db29829a47c0283cc639d4f)), closes [#880](https://github.com/dyphn1/Harness-everything/issues/880)

## [1.36.5](https://github.com/dyphn1/Harness-everything/compare/v1.36.4...v1.36.5) (2026-12-31)

### Bug Fixes

* **board:** see files in new folders and submodules, and close a cd accept ([16fce81](https://github.com/dyphn1/Harness-everything/commit/16fce810942819d94607db2f68ae88b2f26e5e24)), closes [#861](https://github.com/dyphn1/Harness-everything/issues/861) [#867](https://github.com/dyphn1/Harness-everything/issues/867) [#868](https://github.com/dyphn1/Harness-everything/issues/868)
* **gate:** keep asking for a write to a protected file after a hidden cd ([31a395f](https://github.com/dyphn1/Harness-everything/commit/31a395f31b0a38b2f00ab067527d7b10cec53c14)), closes [#859](https://github.com/dyphn1/Harness-everything/issues/859) [#864](https://github.com/dyphn1/Harness-everything/issues/864) [#866](https://github.com/dyphn1/Harness-everything/issues/866) [#867](https://github.com/dyphn1/Harness-everything/issues/867) [#869](https://github.com/dyphn1/Harness-everything/issues/869)
* **gate:** return a relative delete to the agent when a cd is hidden ([62645bd](https://github.com/dyphn1/Harness-everything/commit/62645bdb7bb54333c2799d8b6bac28c658df1ec1)), closes [#859](https://github.com/dyphn1/Harness-everything/issues/859) [#860](https://github.com/dyphn1/Harness-everything/issues/860)
* **installer:** keep installed files out of git in worktrees and with two hosts ([76bc6ac](https://github.com/dyphn1/Harness-everything/commit/76bc6ac059fc263a6825d03b399b0fc8b0967ca8)), closes [#864](https://github.com/dyphn1/Harness-everything/issues/864) [#865](https://github.com/dyphn1/Harness-everything/issues/865)
* **installer:** update guidance and agent files that nobody changed ([523b8e3](https://github.com/dyphn1/Harness-everything/commit/523b8e38da90fd188cc2c91ed2126a63eff9af51)), closes [#869](https://github.com/dyphn1/Harness-everything/issues/869) [#870](https://github.com/dyphn1/Harness-everything/issues/870)
* **skills:** scan every text file, and name no command of this repository ([0995d79](https://github.com/dyphn1/Harness-everything/commit/0995d7971df142c94916df4542bf3fb00e628131)), closes [#871](https://github.com/dyphn1/Harness-everything/issues/871) [#872](https://github.com/dyphn1/Harness-everything/issues/872) [#874](https://github.com/dyphn1/Harness-everything/issues/874) [#875](https://github.com/dyphn1/Harness-everything/issues/875)
* **verify:** count a check after a plain cd, and under powershell on codex ([4ece67a](https://github.com/dyphn1/Harness-everything/commit/4ece67ae84e2bd3eaefc1d1fb0b7ccfb8cfb510e)), closes [#862](https://github.com/dyphn1/Harness-everything/issues/862) [#863](https://github.com/dyphn1/Harness-everything/issues/863) [#866](https://github.com/dyphn1/Harness-everything/issues/866)

## [1.36.4](https://github.com/dyphn1/Harness-everything/compare/v1.36.3...v1.36.4) (2026-12-30)

### Bug Fixes

* **cli:** name a wrong command, pass on what codex said, and print hints that work ([17aae3c](https://github.com/dyphn1/Harness-everything/commit/17aae3c8550a3862314abecc66a06082b2487e0b)), closes [#851](https://github.com/dyphn1/Harness-everything/issues/851) [#845](https://github.com/dyphn1/Harness-everything/issues/845)
* **cli:** print four more hints that work with npx, and tighten the two new checks ([a9dbc59](https://github.com/dyphn1/Harness-everything/commit/a9dbc5997f6a6f3a9a125eef932d5925c00f6776)), closes [#854](https://github.com/dyphn1/Harness-everything/issues/854)
* **cli:** print hints that work with npx, and count a skill once ([28850f7](https://github.com/dyphn1/Harness-everything/commit/28850f7f800d72e8330c86fcb1524a5b22922355)), closes [#854](https://github.com/dyphn1/Harness-everything/issues/854)
* **doctor:** know the shared process, and print four more hints that work with npx ([36ba3ed](https://github.com/dyphn1/Harness-everything/commit/36ba3ed49c5461044b2844f3a0f30179e473d117)), closes [#856](https://github.com/dyphn1/Harness-everything/issues/856) [#854](https://github.com/dyphn1/Harness-everything/issues/854)
* **gate:** count the shared temp folders of macos and linux as temp ([43d2590](https://github.com/dyphn1/Harness-everything/commit/43d2590c0f887930bdc68d178e3828cbe3a2a2eb)), closes [#853](https://github.com/dyphn1/Harness-everything/issues/853)
* **hooks:** compare the changes of a background subagent when it ends ([04cbb08](https://github.com/dyphn1/Harness-everything/commit/04cbb08a72bd3131f2d26fe08d5f6a7ad08ca179)), closes [#850](https://github.com/dyphn1/Harness-everything/issues/850)
* **hooks:** give the finding about a background subagent once, also when two end together ([33f3a20](https://github.com/dyphn1/Harness-everything/commit/33f3a20ffe186f0669a6d562a0ff60b885895d90)), closes [#850](https://github.com/dyphn1/Harness-everything/issues/850)
* **hooks:** keep the limits and claims of each script in the shared process ([3869a8d](https://github.com/dyphn1/Harness-everything/commit/3869a8d9cf1550f0665d8a8db94fe2b3c86d30cf)), closes [#856](https://github.com/dyphn1/Harness-everything/issues/856) [#854](https://github.com/dyphn1/Harness-everything/issues/854)
* **hooks:** remember a told file by commit, and keep the text for the main session ([b8e97e5](https://github.com/dyphn1/Harness-everything/commit/b8e97e5e39aa9a113917799e4a13f6f57c3278ea)), closes [#850](https://github.com/dyphn1/Harness-everything/issues/850)
* tell each file of a subagent once, and close the findings of two reviews ([cd8bc34](https://github.com/dyphn1/Harness-everything/commit/cd8bc34cf1df7c4f090f432fd9a17f5fe604414a)), closes [#850](https://github.com/dyphn1/Harness-everything/issues/850) [#853](https://github.com/dyphn1/Harness-everything/issues/853) [#845](https://github.com/dyphn1/Harness-everything/issues/845)

### Performance Improvements

* **dispatch:** give a worker a few lines instead of the workflow of a coordinator ([fb27e0c](https://github.com/dyphn1/Harness-everything/commit/fb27e0c1badeaa05c3863b2171eeeed51e67297f)), closes [#855](https://github.com/dyphn1/Harness-everything/issues/855)
* **hooks:** run the reminders and records of a tool event in one process ([36082bd](https://github.com/dyphn1/Harness-everything/commit/36082bd58fd16a21bfbcab68521bbd1aaa840809)), closes [#856](https://github.com/dyphn1/Harness-everything/issues/856)

## [1.36.3](https://github.com/dyphn1/Harness-everything/compare/v1.36.2...v1.36.3) (2026-12-30)

### Bug Fixes

* **gate:** do not ask when find only removes the caches of a tool ([f82f210](https://github.com/dyphn1/Harness-everything/commit/f82f210fdc428ddc42e81ab855ae77ec55d185f9)), closes [#848](https://github.com/dyphn1/Harness-everything/issues/848)
* **gate:** keep the temp folder itself guarded and ask git only until the first loss ([76ebe68](https://github.com/dyphn1/Harness-everything/commit/76ebe68e3326abc45c4f4d0189e23b1507af8e03)), closes [#848](https://github.com/dyphn1/Harness-everything/issues/848)
* **gate:** read lists, wildcards and redirects of a delete by their real targets ([22b6576](https://github.com/dyphn1/Harness-everything/commit/22b65761c4988790aec15b6f494098b1f9d82d59)), closes [#848](https://github.com/dyphn1/Harness-everything/issues/848)
* **gate:** return an unreadable delete to the agent and name the path when asking ([11a7da1](https://github.com/dyphn1/Harness-everything/commit/11a7da116b525d82e6739486187f09c81b917105)), closes [#848](https://github.com/dyphn1/Harness-everything/issues/848)

### Performance Improvements

* **gate:** ask the disk about each path once per command ([563a8c9](https://github.com/dyphn1/Harness-everything/commit/563a8c9649c6ea4875be892d2b1f1cdbc07c8f3b)), closes [#848](https://github.com/dyphn1/Harness-everything/issues/848)
* **gate:** judge every delete target once ([4d11dd4](https://github.com/dyphn1/Harness-everything/commit/4d11dd4c4bf04ff735e85b61cefcc79be6cc25a9)), closes [#848](https://github.com/dyphn1/Harness-everything/issues/848)

## [1.36.2](https://github.com/dyphn1/Harness-everything/compare/v1.36.1...v1.36.2) (2026-12-30)

### Bug Fixes

* **codex:** retry a lock release that windows refuses while a peer reads the owner ([ac70a15](https://github.com/dyphn1/Harness-everything/commit/ac70a15c370681469a590baa3386cc7af7868da2)), closes [#846](https://github.com/dyphn1/Harness-everything/issues/846)

## [1.36.1](https://github.com/dyphn1/Harness-everything/compare/v1.36.0...v1.36.1) (2026-12-29)

### Bug Fixes

* **cli:** fewer false remarks, and harness.cmd on windows ([ce68397](https://github.com/dyphn1/Harness-everything/commit/ce6839748581c8bda47b6b90e72c97971c5598d6)), closes [#840](https://github.com/dyphn1/Harness-everything/issues/840) [#841](https://github.com/dyphn1/Harness-everything/issues/841) [#842](https://github.com/dyphn1/Harness-everything/issues/842)
* **cli:** let the help hints work without harness on the path too ([98f270f](https://github.com/dyphn1/Harness-everything/commit/98f270f8252f33c2ea86894501adc419d1778c8c)), closes [#840](https://github.com/dyphn1/Harness-everything/issues/840) [#841](https://github.com/dyphn1/Harness-everything/issues/841) [#842](https://github.com/dyphn1/Harness-everything/issues/842)
* **cli:** print hints that work, and name what a card leaves out ([07612b8](https://github.com/dyphn1/Harness-everything/commit/07612b80b1b44def9d0abd611373c23f7fe69b94)), closes [#840](https://github.com/dyphn1/Harness-everything/issues/840) [#841](https://github.com/dyphn1/Harness-everything/issues/841) [#842](https://github.com/dyphn1/Harness-everything/issues/842)
* **hooks:** hide the windows of the shared launcher too, and write the place of a session whole ([634cc93](https://github.com/dyphn1/Harness-everything/commit/634cc936d34cf2873f2f1a23323f38a838db740f)), closes [#836](https://github.com/dyphn1/Harness-everything/issues/836) [#838](https://github.com/dyphn1/Harness-everything/issues/838)
* **hooks:** open no console window on windows ([13b7fa0](https://github.com/dyphn1/Harness-everything/commit/13b7fa0c040e440e9b1f88e0e1a1cdfdd4e27e07)), closes [#836](https://github.com/dyphn1/Harness-everything/issues/836) [#838](https://github.com/dyphn1/Harness-everything/issues/838)

## [1.36.0](https://github.com/dyphn1/Harness-everything/compare/v1.35.0...v1.36.0) (2026-12-29)

### Features

* **opencode:** record the workflow plan through a tool of the plugin ([c4b0d82](https://github.com/dyphn1/Harness-everything/commit/c4b0d829333f3d97f1b977f2b55ae3555551c841)), closes [#827](https://github.com/dyphn1/Harness-everything/issues/827)

### Bug Fixes

* **board:** print commands of the same installation, and judge lessons by their own command ([82750cc](https://github.com/dyphn1/Harness-everything/commit/82750cc97903eb4876056d5faadf12c355777254)), closes [#826](https://github.com/dyphn1/Harness-everything/issues/826) [#754](https://github.com/dyphn1/Harness-everything/issues/754)
* **cli:** verify plugin installations, say what is missing, and finish a stopped opencode install ([53d73f5](https://github.com/dyphn1/Harness-everything/commit/53d73f5892b45bf92adeef0702efd02a94c7d83d)), closes [#824](https://github.com/dyphn1/Harness-everything/issues/824) [#825](https://github.com/dyphn1/Harness-everything/issues/825) [#829](https://github.com/dyphn1/Harness-everything/issues/829)
* close the findings of two reviews of the common branch ([bf2379c](https://github.com/dyphn1/Harness-everything/commit/bf2379c0d83099d7ec70a9acbaaba1bd9f6f35dc)), closes [#751](https://github.com/dyphn1/Harness-everything/issues/751) [#754](https://github.com/dyphn1/Harness-everything/issues/754) [#824](https://github.com/dyphn1/Harness-everything/issues/824) [#827](https://github.com/dyphn1/Harness-everything/issues/827) [#829](https://github.com/dyphn1/Harness-everything/issues/829) [#833](https://github.com/dyphn1/Harness-everything/issues/833)
* **docs:** hash blobs in the same process ([526bde2](https://github.com/dyphn1/Harness-everything/commit/526bde291b2e1c82737426051a84f09d920149bb)), closes [#392](https://github.com/dyphn1/Harness-everything/issues/392)
* **hooks:** do not repeat the environment header without a real move ([1189da4](https://github.com/dyphn1/Harness-everything/commit/1189da4833e34aff74a45120d4ac39a7126fbbb8))
* **hooks:** keep the place of every agent apart, and let no late call undo a move ([94fd5c7](https://github.com/dyphn1/Harness-everything/commit/94fd5c78055ad4d002abdf559be8753bbb796918)), closes [#832](https://github.com/dyphn1/Harness-everything/issues/832)
* let the controller judge the stages, and read every single command as one ([54c08bc](https://github.com/dyphn1/Harness-everything/commit/54c08bc04dfc7a7317a2659f866d0e1b61ba0f03)), closes [#754](https://github.com/dyphn1/Harness-everything/issues/754) [#827](https://github.com/dyphn1/Harness-everything/issues/827)
* **opencode:** run the workflow commands of a session in turn, and store stages by rename ([98a1abd](https://github.com/dyphn1/Harness-everything/commit/98a1abd00a79950d2cbee186f9b56f86c10a184f)), closes [#827](https://github.com/dyphn1/Harness-everything/issues/827)
* **predictor:** keep the hook pipes out of the server on windows ([9dec71a](https://github.com/dyphn1/Harness-everything/commit/9dec71a81d872e7679762c7a0a7f5ab75ca988a9))
* **telemetry:** name the host that runs the hook, not the one that started it ([d23ed28](https://github.com/dyphn1/Harness-everything/commit/d23ed280e6d07d4d0d3773b400e1beb48e6b726b)), closes [#751](https://github.com/dyphn1/Harness-everything/issues/751) [#828](https://github.com/dyphn1/Harness-everything/issues/828)
* **update:** only broken hooks among the doctor findings fail an update ([3d9453b](https://github.com/dyphn1/Harness-everything/commit/3d9453bfde7ca52e5ce0e852926bd7e96c00d394)), closes [#833](https://github.com/dyphn1/Harness-everything/issues/833) [#835](https://github.com/dyphn1/Harness-everything/issues/835)

## [1.35.0](https://github.com/dyphn1/Harness-everything/compare/v1.34.0...v1.35.0) (2026-12-29)

### Features

* **dispatch:** support Windows unelevated codex, agy modes, and opencode --standalone ([9110c00](https://github.com/dyphn1/Harness-everything/commit/9110c009e78ebbca15777aee2d951620876a8990))

### Bug Fixes

* **update:** delete plugin update backups after sync ([c92a7f7](https://github.com/dyphn1/Harness-everything/commit/c92a7f78def1b1570149479a4d9e6b614d62ea34))
* **update:** harden backup cleanup identity, dry-run safety, and rollback ([7913e06](https://github.com/dyphn1/Harness-everything/commit/7913e06495ab6c7adbd9dc46082585a6059ff2fd))
* **update:** rename cleanup ledger fields to satisfy bigint .ino AST guard ([71e4229](https://github.com/dyphn1/Harness-everything/commit/71e4229d9fcc5b34fcb2e144f0df6dc545d4e0de))

## [1.34.0](https://github.com/dyphn1/Harness-everything/compare/v1.33.0...v1.34.0) (2026-12-29)

### Features

* **cli:** detect and repair installed hosts ([460737b](https://github.com/dyphn1/Harness-everything/commit/460737bc506a261deefb939e4997ab1d7b29090f)), closes [#778](https://github.com/dyphn1/Harness-everything/issues/778)
* **cli:** preview and migrate legacy hooks with update ([08287a9](https://github.com/dyphn1/Harness-everything/commit/08287a96b25ad8a603bee9d04164368f8a7da3f4))
* **cli:** route explicit host installs through plugin updates ([b5de171](https://github.com/dyphn1/Harness-everything/commit/b5de1718552d7857b86b5b57f7f3b9a2ed205605))

### Bug Fixes

* **agy:** stop bundling repo agents guide as global plugin rule ([fba623a](https://github.com/dyphn1/Harness-everything/commit/fba623afceaceda86d6f917f9a58bfac7520c496)), closes [#808](https://github.com/dyphn1/Harness-everything/issues/808)
* **cli:** apply a single reviewed update plan ([40fd50b](https://github.com/dyphn1/Harness-everything/commit/40fd50b1ac1b59f1de4e0d7f4b4698105fb19eba)), closes [#778](https://github.com/dyphn1/Harness-everything/issues/778)
* **cli:** check rule paths for actual links ([048c265](https://github.com/dyphn1/Harness-everything/commit/048c265e6bd7d855a5bfd1184a5d526d81065472)), closes [#778](https://github.com/dyphn1/Harness-everything/issues/778)
* **cli:** resolve user paths for copilot discovery ([c949741](https://github.com/dyphn1/Harness-everything/commit/c9497417dd9578bde79752dca01a6a0bb99a0690)), closes [#778](https://github.com/dyphn1/Harness-everything/issues/778)
* **installer:** clean unused canonical copies after link fallback ([906cd39](https://github.com/dyphn1/Harness-everything/commit/906cd3926262b34759090c7f0be4ba4bc631010d))
* **installer:** give offline agents a local routing path ([faa4276](https://github.com/dyphn1/Harness-everything/commit/faa4276b77602138ca825b7e425058652fff7e6a))
* **installer:** remove legacy hooks on claude reinstall ([31173ec](https://github.com/dyphn1/Harness-everything/commit/31173ec5ea946fdbd7cb3bcd64f9f16a49f6b6c1))
* **usage:** print clean report help for both flags ([5433977](https://github.com/dyphn1/Harness-everything/commit/543397781cf9c96ce7370e2de22c4e6af8b6984d))

## [1.33.0](https://github.com/dyphn1/Harness-everything/compare/v1.32.0...v1.33.0) (2026-12-28)

### Features

* **action-gate:** let the user name scratch folders, and count bin as a cache ([d8bf491](https://github.com/dyphn1/Harness-everything/commit/d8bf491c9199b3d28fd635e6c20865dfd08ce8b9))
* **action-gate:** record built-in subagents of codex and antigravity as workers ([2e26f1a](https://github.com/dyphn1/Harness-everything/commit/2e26f1a5d1ee2be8746b20207f9913db2e158243))
* **action-gate:** record what can be repaired on codex and antigravity ([5accc3e](https://github.com/dyphn1/Harness-everything/commit/5accc3e8ed5b543a950fa92b5f8b456da4691d3b))
* **action-gate:** stop workers, and ask only for what cannot be repaired ([6dce7ac](https://github.com/dyphn1/Harness-everything/commit/6dce7ac158722d6fbb2620035efa41e699eaab89))

### Bug Fixes

* **action-gate:** count a windows path on another system as uncertain ([357f2eb](https://github.com/dyphn1/Harness-everything/commit/357f2eb1a295e4af623595786b974a7e6044f236))

## [1.32.0](https://github.com/dyphn1/Harness-everything/compare/v1.31.3...v1.32.0) (2026-12-28)

### Features

* **action-gate:** record whether a worker runs the call ([8149a95](https://github.com/dyphn1/Harness-everything/commit/8149a952c03ab8b4cdfb2691f3b348620d9e0b2a))

### Bug Fixes

* **codex:** do not let a reminder replace the report of a worker ([d2cca15](https://github.com/dyphn1/Harness-everything/commit/d2cca1503bb28d4d86cc61d591bd67d4b71c1da3)), closes [#789](https://github.com/dyphn1/Harness-everything/issues/789)
* **dispatch:** start runners that npm installed on windows ([8d7f14b](https://github.com/dyphn1/Harness-everything/commit/8d7f14b8bb706ddc74474bc45040fd39dbdd46f7)), closes [#783](https://github.com/dyphn1/Harness-everything/issues/783)
* **gate:** read windows command names the same way everywhere ([f79026e](https://github.com/dyphn1/Harness-everything/commit/f79026e6e59eb061d59d3df7d24177b395be899e)), closes [#779](https://github.com/dyphn1/Harness-everything/issues/779) [#780](https://github.com/dyphn1/Harness-everything/issues/780) [#782](https://github.com/dyphn1/Harness-everything/issues/782)
* **hooks:** say how often a batch of subagents can warn ([68b77d4](https://github.com/dyphn1/Harness-everything/commit/68b77d45fb6593dd3c9bd8b0db34d774ffa003bc))
* **install:** write no hooks that point into the npx cache ([f428127](https://github.com/dyphn1/Harness-everything/commit/f4281274affaf53d7724d481ac5c9615c055eb57)), closes [#777](https://github.com/dyphn1/Harness-everything/issues/777)
* **predictor:** score on one thread, so the server stops growing on windows ([0f0a196](https://github.com/dyphn1/Harness-everything/commit/0f0a1966b2cf09a4b4b931580b4e94f02b612276)), closes [#784](https://github.com/dyphn1/Harness-everything/issues/784)
* **workflow:** record a plan without json, and say what a command is missing ([526330a](https://github.com/dyphn1/Harness-everything/commit/526330a78a7bf599dee911c6a53829edaf42087f)), closes [#785](https://github.com/dyphn1/Harness-everything/issues/785) [#793](https://github.com/dyphn1/Harness-everything/issues/793)

## [1.31.3](https://github.com/dyphn1/Harness-everything/compare/v1.31.2...v1.31.3) (2026-12-27)

### Bug Fixes

* **cli:** take -h for the parts of dispatch, and more than one --skill ([b99f3f7](https://github.com/dyphn1/Harness-everything/commit/b99f3f766484a0b6a5b708a412f8ef1acae0d1c6))
* close the small findings of the reviews and the checklist ([12efc6e](https://github.com/dyphn1/Harness-everything/commit/12efc6e14c2c3044a995747aad06df51c95aa441))

## [1.31.2](https://github.com/dyphn1/Harness-everything/compare/v1.31.1...v1.31.2) (2026-12-27)

### Bug Fixes

* **cli:** start every command with the running node, and test what a person types ([aca5667](https://github.com/dyphn1/Harness-everything/commit/aca5667963151ffe7af47f9a06f519a9d441679d))
* **hooks:** let the reminders reach the model on codex ([81b2cf4](https://github.com/dyphn1/Harness-everything/commit/81b2cf4085ddc7519f958ebc39f73cb0930467ab))
* **install:** hide linked skills from git for every host ([1dec81e](https://github.com/dyphn1/Harness-everything/commit/1dec81e0e9a9421f23bf4b4aac1f586d935f22c7))
* **install:** keep the files of the user and say what really happened ([2bcf7d5](https://github.com/dyphn1/Harness-everything/commit/2bcf7d5b66cbdf391e18ea6f23863f61781406a9))
* judge our reference files by content, and fail a suite that ran out of time ([7b041f8](https://github.com/dyphn1/Harness-everything/commit/7b041f8e8e15532529d99cfce52883cfb32b33f5))
* never write through a link, keep records honest, and count a check before a read ([2844d22](https://github.com/dyphn1/Harness-everything/commit/2844d22ca3f4e1c7c68e62d0e40fa8e38541d568))
* **predictor:** start no second server when the first gets ready in between ([92d493f](https://github.com/dyphn1/Harness-everything/commit/92d493f738f4025a1e28388c402108b4a9037953))
* **session:** do not crash outside a git repository, and stay silent without harness ([eb1bc98](https://github.com/dyphn1/Harness-everything/commit/eb1bc98aa3dab9d7c4f695cfd4e8f1bd6a2a9cd2))
* **telemetry:** write no state file when it is off ([c11b152](https://github.com/dyphn1/Harness-everything/commit/c11b152ba6e4e16904528abb052f49e152d48da8))

### Performance Improvements

* **predictor:** halve the memory of the scorer and read model files in pieces ([37e9e95](https://github.com/dyphn1/Harness-everything/commit/37e9e955894047e85f1c7b864c633636c453e847))
* **routing:** classify a prompt in the hook process instead of a second one ([331225b](https://github.com/dyphn1/Harness-everything/commit/331225b87ac12778b8cea35f03eb43a2aecf49d9))

## [1.31.1](https://github.com/dyphn1/Harness-everything/compare/v1.31.0...v1.31.1) (2026-12-27)

### Bug Fixes

* **gate:** count a rename only when a commit follows it ([1532f6c](https://github.com/dyphn1/Harness-everything/commit/1532f6c8ba47ee125a8af94459802f32410c656e))
* let an update reach the running predictor, and close small gaps ([53ec953](https://github.com/dyphn1/Harness-everything/commit/53ec9531c76d1afc883ee7aa44fe2f393f17462d))
* **memory:** read a word before a quote or bracket as the word ([5acffe4](https://github.com/dyphn1/Harness-everything/commit/5acffe4dae7c23fd832d23a5977649fcb2e190dc))

## [1.31.0](https://github.com/dyphn1/Harness-everything/compare/v1.30.0...v1.31.0) (2026-12-27)

### Features

* **gate:** ask when a secrets file is pushed, not when it is added ([9886c28](https://github.com/dyphn1/Harness-everything/commit/9886c282050faa2436b0b9c49890a26d1084632d))

### Bug Fixes

* **gate:** do not guess what a push sends after a merge or a switch ([d2336c2](https://github.com/dyphn1/Harness-everything/commit/d2336c2c58ef393747e05281720c32353c9922b7))
* **gate:** follow a change of the branch inside one command ([98b2613](https://github.com/dyphn1/Harness-everything/commit/98b26136d145e0beb3900321ad5d51045683023c))
* **gate:** follow harness push, matching branches and new commits ([5fd7648](https://github.com/dyphn1/Harness-everything/commit/5fd76480d3d8f637101cb347db43d1e14fa8dd53))
* **gate:** read from git what a push sends ([5c807ba](https://github.com/dyphn1/Harness-everything/commit/5c807baa756b80cf9795ccb2adc7baf27babab1c))
* **gate:** see a rename to a secrets file, and name every file ([c18c0ee](https://github.com/dyphn1/Harness-everything/commit/c18c0eec103c67337abcefd90ef8fa3aad9d4016)), closes [#745](https://github.com/dyphn1/Harness-everything/issues/745)
* show rules on the same subject, and close small gaps ([7230942](https://github.com/dyphn1/Harness-everything/commit/723094218bb26a8be2b0d1601ced47d7b0fd593a))

## [1.30.0](https://github.com/dyphn1/Harness-everything/compare/v1.29.0...v1.30.0) (2026-12-27)

### Features

* **cli:** hand out work with one command in every project ([ea73159](https://github.com/dyphn1/Harness-everything/commit/ea73159bf42eb2c3ff05fb0dc59a022dc73bd705))
* **gate:** stop a wait loop that finds itself, and offer harness wait ([f6b4e21](https://github.com/dyphn1/Harness-everything/commit/f6b4e2194f1cb1d22db9c070136fb23e7d59f101))
* **gate:** stop a wait that can go on for ever ([37033ec](https://github.com/dyphn1/Harness-everything/commit/37033ec1938e98e5cbc5e49cb425a78fe8664518))
* **memory:** let the words of the user permit a lasting lesson ([79efc1b](https://github.com/dyphn1/Harness-everything/commit/79efc1b344980c103acb9d8fc10460fdbfe72f28)), closes [#771](https://github.com/dyphn1/Harness-everything/issues/771)

### Bug Fixes

* **board:** let a card lead to its work, and name a broken one ([aa38f4a](https://github.com/dyphn1/Harness-everything/commit/aa38f4ad4d94f578f2ff00cd62421e89c2bb1e08))
* check what is pushed, and keep a real secret on codex ([66a33e9](https://github.com/dyphn1/Harness-everything/commit/66a33e9be9c189c2a908023f8509fefcfb9f9493))
* **cli:** judge a resting report like a finished one ([3899836](https://github.com/dyphn1/Harness-everything/commit/3899836e0c72d0d9199b905b590b098aeb1cdb29)), closes [#771](https://github.com/dyphn1/Harness-everything/issues/771)
* **gate:** count exit and done only where a command can start ([ef7fffb](https://github.com/dyphn1/Harness-everything/commit/ef7fffb3d9264fde6eabe9b36c10ebfc9adbbb39))
* **gate:** let a wait pass that filters out its own process ([72c1eb8](https://github.com/dyphn1/Harness-everything/commit/72c1eb81dd660b022b8e73b65ebbafcb5a71acdd))
* **gate:** read no quoted words as commands in a wait loop ([c341be5](https://github.com/dyphn1/Harness-everything/commit/c341be576e05ab5070a51957902296191176d7f9))
* **gate:** stop only a wait that is certain to go on ([4637adc](https://github.com/dyphn1/Harness-everything/commit/4637adc02d70c97013a8ad428dd1493960664dfa))
* **hooks:** give a child a large input as a file on macos ([a112957](https://github.com/dyphn1/Harness-everything/commit/a112957fc58b01bfcafde5bf6cf0c6aa5dda0e03)), closes [#392](https://github.com/dyphn1/Harness-everything/issues/392)
* **installer:** say what was done, and leave the rest to the user ([c44e6a8](https://github.com/dyphn1/Harness-everything/commit/c44e6a88028b49d7657851bfacb5939e2c63dfbf))
* let push pass with ignored files, and remind of waits that may hang ([eb6db33](https://github.com/dyphn1/Harness-everything/commit/eb6db3310d8097fd3cfa63a693513f34fb0407ee))
* **memory:** count a message that is delivered twice as one ([fd060d0](https://github.com/dyphn1/Harness-everything/commit/fd060d0fff63c2a6f9347eeb86d34d2f3b8653f0)), closes [#771](https://github.com/dyphn1/Harness-everything/issues/771)
* **memory:** find a quoted sentence that holds a file name ([c631cf1](https://github.com/dyphn1/Harness-everything/commit/c631cf1485e97232f38df15e426e22b7b0661739)), closes [#771](https://github.com/dyphn1/Harness-everything/issues/771)
* **memory:** keep what was said and what was used in separate files ([dc1788a](https://github.com/dyphn1/Harness-everything/commit/dc1788a0e57f1bc7e79eeb25291a47bd692e3dc4)), closes [#771](https://github.com/dyphn1/Harness-everything/issues/771)
* **memory:** leave the meaning of a request to the agent ([c358733](https://github.com/dyphn1/Harness-everything/commit/c3587334aa2f8e0f80d897b89d32de033fcb3dd3)), closes [#771](https://github.com/dyphn1/Harness-everything/issues/771)
* **memory:** use the words of the user at the write itself ([349a38b](https://github.com/dyphn1/Harness-everything/commit/349a38bf94faff602ebccd78082863d8a333c07c)), closes [#771](https://github.com/dyphn1/Harness-everything/issues/771)
* **pr-wait:** count only the newest run of a check ([1d6ecc8](https://github.com/dyphn1/Harness-everything/commit/1d6ecc81407835a150c01a0dd7a5d757c738e5ef))
* **pr-wait:** refuse a name that fits more than one check ([0b5298e](https://github.com/dyphn1/Harness-everything/commit/0b5298ebd5e9ed1cdab86d5a2dd62c8b0becc5e5)), closes [#771](https://github.com/dyphn1/Harness-everything/issues/771)
* **pr-wait:** tell runs apart by their number ([1a0b26e](https://github.com/dyphn1/Harness-everything/commit/1a0b26e455ae68891bbfef051551b1beb1936cb5))
* reach the shipped hooks with the open cards ([2ae9b81](https://github.com/dyphn1/Harness-everything/commit/2ae9b812d872ac53e1090ac1c566220a2efab10b))

## [1.29.0](https://github.com/dyphn1/Harness-everything/compare/v1.28.0...v1.29.0) (2026-12-27)

### Features

* **router:** decide again at each large stage of the work ([971ee6f](https://github.com/dyphn1/Harness-everything/commit/971ee6fe90cfebf9a2a4c2911b3e293e419318e4))
* **workflow:** give each worker its place and boundary from the start ([8b8db24](https://github.com/dyphn1/Harness-everything/commit/8b8db241a9145318283a97c2512966ed941ee561))

### Bug Fixes

* answer empty states, read negations and correct outdated documents ([ff9ee36](https://github.com/dyphn1/Harness-everything/commit/ff9ee36d44e81651eabbf29bbcc12983e94348bd))
* decide memory permission in one place and keep every saved copy ([1489c36](https://github.com/dyphn1/Harness-everything/commit/1489c361b1bdac3d5ea71e503887cc2322287858))
* decide ownership by what was shipped, not by a name ([dc93afd](https://github.com/dyphn1/Harness-everything/commit/dc93afd03329866420bc12315fc85b2944998e82))
* **installer:** keep the project's lessons when harness is removed ([c0a2011](https://github.com/dyphn1/Harness-everything/commit/c0a201115cd1d338152990a76fa9e9748141c1a2))
* **installer:** let only the options say where uninstall works ([82045d5](https://github.com/dyphn1/Harness-everything/commit/82045d560cff9597d7c36df7f9d57509b8e90a47))
* **installer:** load the path helper only when a path is printed ([c57e1ce](https://github.com/dyphn1/Harness-everything/commit/c57e1ceb9a3b4fef285a6af2d8c45ecc11481fd1))
* **installer:** mark the files that the installer makes ([49daa73](https://github.com/dyphn1/Harness-everything/commit/49daa73c4ed081e023f3d36232f3efc5d3322aeb))
* **installer:** redraw the menus in place and explain every command ([5f7fe5d](https://github.com/dyphn1/Harness-everything/commit/5f7fe5d8b261fdbd80974739e1726031476e4f18))
* keep a started workflow valid and global changes out of the project ([be36dc1](https://github.com/dyphn1/Harness-everything/commit/be36dc1973e677a29b4c247353431f33d3e02816))
* keep the frozen state format and the evidence text of the readme ([7e35852](https://github.com/dyphn1/Harness-everything/commit/7e358527025be144c5dcde25ca71089818aed624))
* match the whole hook command and take permission only from a request ([70a39d9](https://github.com/dyphn1/Harness-everything/commit/70a39d92f3fc3adda0ba23006eb5ce95e805f29f))
* **plugin-sync:** name a missing codex home only when codex complains about it ([7211879](https://github.com/dyphn1/Harness-everything/commit/7211879dad8c61c34b5069c7d4cb234c1c6809da))
* remove only what harness wrote, and keep approvals across stages ([ec8081c](https://github.com/dyphn1/Harness-everything/commit/ec8081c51cc7782e16c6ad6d500d18e94f31a59d))
* **router:** understand a report, a how-to and a short refusal ([dc223ce](https://github.com/dyphn1/Harness-everything/commit/dc223ce39693cd63260bf3370545969acc05aa19))

### Performance Improvements

* **predictor:** keep the lesson index in packed arrays ([a919cc8](https://github.com/dyphn1/Harness-everything/commit/a919cc88958f06d872b7c47b4c846bf49ab4f891))

## [1.28.0](https://github.com/dyphn1/Harness-everything/compare/v1.27.0...v1.28.0) (2026-12-26)

### Features

* **gate:** ask before secrets leave the machine by more ways ([b28662b](https://github.com/dyphn1/Harness-everything/commit/b28662b5ae3e102af679b3626ff24240eb044103))
* **gate:** let the user refuse secrets that would leave the machine ([def6dc5](https://github.com/dyphn1/Harness-everything/commit/def6dc5d1be08d79860eae835f68bed155f29eaa))

### Bug Fixes

* **gate:** close the ways out that an independent review found ([e1f9b36](https://github.com/dyphn1/Harness-everything/commit/e1f9b364f39bf6d7ba2c2aac0576023ea8e3193b))
* **gate:** find here-documents in quotes by reading, not by a pattern ([f605df1](https://github.com/dyphn1/Harness-everything/commit/f605df164ea6ebb82ca5730753d96e04aa748a8b))
* **gate:** let long text hold calls over lines and simple backslashes ([78c779b](https://github.com/dyphn1/Harness-everything/commit/78c779b8a02876724d9645c2a10926dc2bf51738))
* **gate:** read text that the shell does not expand as text ([c6a9231](https://github.com/dyphn1/Harness-everything/commit/c6a9231ce7b8ae8c39fd0e76b416ecc7ad13ed78))
* **gate:** recognise one exact form of long text in quotes ([cc78f5e](https://github.com/dyphn1/Harness-everything/commit/cc78f5e6843cb99db3b6d0cbb82fd29991194430))
* **gate:** require paired brackets and quotes in long text ([dbb6f49](https://github.com/dyphn1/Harness-everything/commit/dbb6f49190a0ee915451eeeff5d98a6410ff9f99))

## [1.27.0](https://github.com/dyphn1/Harness-everything/compare/v1.26.6...v1.27.0) (2026-12-26)

### Features

* **cli:** add fixed commands for a ready worktree and a checked push ([5e4cdd2](https://github.com/dyphn1/Harness-everything/commit/5e4cdd2110e496b5b36405d624c52f2511a04765))
* **cli:** add fixed commands for waiting on a pull request and listing processes ([d0ef085](https://github.com/dyphn1/Harness-everything/commit/d0ef08506570edbfc42fd00135a961004fb40491))

### Bug Fixes

* **cli:** ask the remote that is pushed to, and lock yarn installs ([7f596d6](https://github.com/dyphn1/Harness-everything/commit/7f596d61c258af8a4768bc75c16d4e146c05f97e))
* **cli:** show the program and not the thread name on linux ([56bd900](https://github.com/dyphn1/Harness-everything/commit/56bd9009e7aed428650059757664108554a96991))
* **experience:** keep planned test failures out of the user's error store ([618cda2](https://github.com/dyphn1/Harness-everything/commit/618cda2851d8b260799fb2386851f4d9cacc69ab))
* **hooks:** close the gaps an independent review found in the secret mask ([e21e2cc](https://github.com/dyphn1/Harness-everything/commit/e21e2cc74490ff6f235603dff4e1319d49e3bd5b))
* **hooks:** hide secret values in tool output before the model reads them ([c02011b](https://github.com/dyphn1/Harness-everything/commit/c02011bc16d970abfbeb4b31f4ee4238bc6d616d))
* **hooks:** rework the secret mask, pr-wait and ps after the second review ([b70fd3c](https://github.com/dyphn1/Harness-everything/commit/b70fd3c8363c42f43e22f95e4d33e04e2475921c))
* **hooks:** send three multi-agent warnings to the model on claude code ([8236d61](https://github.com/dyphn1/Harness-everything/commit/8236d615fdbb22b06ba0ec986503c6cea27240d2)), closes [#760](https://github.com/dyphn1/Harness-everything/issues/760)
* **hooks:** settle the third review of the secret mask and the dispatcher ([4ec56eb](https://github.com/dyphn1/Harness-everything/commit/4ec56ebe8dd41c5382287d5bc712e797e9f148c7))

## [1.26.6](https://github.com/dyphn1/Harness-everything/compare/v1.26.5...v1.26.6) (2026-12-25)

### Bug Fixes

* **bootstrap:** stop asking plugin users to repair a working installation ([85d1a84](https://github.com/dyphn1/Harness-everything/commit/85d1a84a379bc4071180ac130780a6524440cc81)), closes [#761](https://github.com/dyphn1/Harness-everything/issues/761)

## [1.26.5](https://github.com/dyphn1/Harness-everything/compare/v1.26.4...v1.26.5) (2026-12-25)

### Bug Fixes

* **hooks:** drop three claude reminders that never reached the model ([55996a3](https://github.com/dyphn1/Harness-everything/commit/55996a3b3b9ada4b1ff0468ff191cb65f7206367)), closes [#758](https://github.com/dyphn1/Harness-everything/issues/758) [#760](https://github.com/dyphn1/Harness-everything/issues/760)
* **hooks:** remind once for each edited version of a file ([b8a1522](https://github.com/dyphn1/Harness-everything/commit/b8a15221c88f23d304b98da69c8968ddd8ae3943)), closes [#758](https://github.com/dyphn1/Harness-everything/issues/758)
* **hooks:** scan for edited files at most once for each recorded edit ([376053b](https://github.com/dyphn1/Harness-everything/commit/376053b295a3ed81afb0a15cb46e597528c224b8)), closes [#758](https://github.com/dyphn1/Harness-everything/issues/758)
* **hooks:** send the closing reminder to the model on claude code ([6758461](https://github.com/dyphn1/Harness-everything/commit/67584612ac903ba3c6e778efd45cdf6c173f1236)), closes [#758](https://github.com/dyphn1/Harness-everything/issues/758) [#757](https://github.com/dyphn1/Harness-everything/issues/757)
* **install:** accept arguments after the script of a claude hook ([2625eb1](https://github.com/dyphn1/Harness-everything/commit/2625eb17820ac84fdced6901ed257288507c1f38)), closes [#758](https://github.com/dyphn1/Harness-everything/issues/758)
* **install:** read the script of a claude hook from its quotes ([ed85acd](https://github.com/dyphn1/Harness-everything/commit/ed85acdd32aa4c7e692d2d7b8caeacb5d93621bc)), closes [#758](https://github.com/dyphn1/Harness-everything/issues/758)
* **v2:** stop calling a passed command that is not a test a failure ([7855f7b](https://github.com/dyphn1/Harness-everything/commit/7855f7b9a7069b29c8ba1830b382e4ae5fd4fe33)), closes [#757](https://github.com/dyphn1/Harness-everything/issues/757)

## [1.26.4](https://github.com/dyphn1/Harness-everything/compare/v1.26.3...v1.26.4) (2026-12-25)

### Bug Fixes

* **v2:** keep the submodule advice when the paths are long ([0ca87e0](https://github.com/dyphn1/Harness-everything/commit/0ca87e00402f32b7d933b2cc408461bbabe0571e))
* **v2:** record a submodule commit outside only when the work is complete ([2d794d4](https://github.com/dyphn1/Harness-everything/commit/2d794d4b42a86eea74ef932088923f1e77beec1c))

## [1.26.3](https://github.com/dyphn1/Harness-everything/compare/v1.26.2...v1.26.3) (2026-12-25)

### Bug Fixes

* **hooks:** keep the scan wait under parallel calls and clock changes ([0efc80b](https://github.com/dyphn1/Harness-everything/commit/0efc80bb4a1081d30ab0c79d3b65f663e6dc1541))
* **hooks:** stop scanning a large repository before every tool call ([b1e8f55](https://github.com/dyphn1/Harness-everything/commit/b1e8f556dd6860d988d057cb6304c89b4f695b54))
* **v2:** find old-style and nested submodules, and read their names with git ([3a3add3](https://github.com/dyphn1/Harness-everything/commit/3a3add34e6eae425269362bd041faa799d1b0d73))
* **v2:** treat a superproject and its submodules as one piece of work ([666c2bb](https://github.com/dyphn1/Harness-everything/commit/666c2bbe727a15d897a8ad9cf1160b81026bc669))
* **verify:** count go vet, go build and more cargo checks in the source file ([bdb18b1](https://github.com/dyphn1/Harness-everything/commit/bdb18b11c1d1672cf63d52c91a2b30c0c05b0c20))

## [1.26.2](https://github.com/dyphn1/Harness-everything/compare/v1.26.1...v1.26.2) (2026-12-25)

### Bug Fixes

* **plugin-sync:** update a codex plugin left behind by marketplace upgrade ([e345914](https://github.com/dyphn1/Harness-everything/commit/e345914b8e3d8e7db11f70a00e9fecab679bb41a))

## [1.26.1](https://github.com/dyphn1/Harness-everything/compare/v1.26.0...v1.26.1) (2026-12-25)

### Bug Fixes

* **codex:** apply the action gate when claude code started codex ([46e94e2](https://github.com/dyphn1/Harness-everything/commit/46e94e242d324f4e86da935cbebd55aaabf08c15))
* **codex:** stop a call whose hook input is broken or late ([ffad3b3](https://github.com/dyphn1/Harness-everything/commit/ffad3b33ff6d1714ebf448395e16dcd368703191)), closes [#750](https://github.com/dyphn1/Harness-everything/issues/750)

## [1.26.0](https://github.com/dyphn1/Harness-everything/compare/v1.25.2...v1.26.0) (2026-12-25)

### Features

* **action-gate:** ask before a high-risk action the first time ([efa78ec](https://github.com/dyphn1/Harness-everything/commit/efa78ecd481c015cf70b6342e313ca6d450fc3d7)), closes [#745](https://github.com/dyphn1/Harness-everything/issues/745)
* **action-gate:** leave changes that can be undone to the host ([2c92087](https://github.com/dyphn1/Harness-everything/commit/2c920876fef60fcf8a5aaec93da4f8bb35503294)), closes [#745](https://github.com/dyphn1/Harness-everything/issues/745)
* **action-gate:** notice secrets files and downloaded scripts ([3f3bd96](https://github.com/dyphn1/Harness-everything/commit/3f3bd96151bee8a69f054ec9d5849845647679c9)), closes [#745](https://github.com/dyphn1/Harness-everything/issues/745)
* **board:** record the commit a card started from ([1ccd804](https://github.com/dyphn1/Harness-everything/commit/1ccd80471eadd94940eb54946a24ab275683ecf0))

### Bug Fixes

* **action-gate:** cover the gaps of the second review ([ea7d3b6](https://github.com/dyphn1/Harness-everything/commit/ea7d3b6ea9c274e5b451432a094acc070dc8850e)), closes [#745](https://github.com/dyphn1/Harness-everything/issues/745)
* **action-gate:** follow folders and redirections correctly ([a2f6501](https://github.com/dyphn1/Harness-everything/commit/a2f650176b1dc45e1ee33dab60286ce78b3862e8)), closes [#745](https://github.com/dyphn1/Harness-everything/issues/745)
* **action-gate:** judge merges, releases and access by the operation ([3ef3f0b](https://github.com/dyphn1/Harness-everything/commit/3ef3f0b41df3d10dc5864d67d20731265ee5f7a0)), closes [#745](https://github.com/dyphn1/Harness-everything/issues/745)
* **action-gate:** keep every rule fast on long commands ([1757e96](https://github.com/dyphn1/Harness-everything/commit/1757e96e6b797cb4eadd909abb4b73413a40961c)), closes [#745](https://github.com/dyphn1/Harness-everything/issues/745)
* **action-gate:** record an approval only for the call that was asked ([4f495c2](https://github.com/dyphn1/Harness-everything/commit/4f495c25d61645b1ed77db43fa990cddcc1c3d19)), closes [#745](https://github.com/dyphn1/Harness-everything/issues/745)

## [1.25.2](https://github.com/dyphn1/Harness-everything/compare/v1.25.1...v1.25.2) (2026-12-24)

### Bug Fixes

* **board:** accept only plain settings and results no host calls failed ([9d817a0](https://github.com/dyphn1/Harness-everything/commit/9d817a0679b3020adb8678be98754b1ad1ed0ecf))
* **board:** close a card when the session itself runs its check ([c6c8e34](https://github.com/dyphn1/Harness-everything/commit/c6c8e349f3cc2baf9e31f4b26b12adb5f8f2ddad))
* **board:** compare the accept command word for word ([7442945](https://github.com/dyphn1/Harness-everything/commit/74429451065886bf8cde0f9ae1eeae4381a2c863))
* **board:** count only a run that equals harness verify ([910314e](https://github.com/dyphn1/Harness-everything/commit/910314ee5f9c37a2c5fd961f645f903d4ec5cf0f))
* **board:** show a renamed skill by its current name ([71dfda3](https://github.com/dyphn1/Harness-everything/commit/71dfda39fe8b88bd62d08caff4e1ab648861383f))
* **hooks:** a tool input can no longer call its own action harmless ([48a028c](https://github.com/dyphn1/Harness-everything/commit/48a028c6f580ee265a46d6f6823f64da62ba3d40))
* **hooks:** keep the trusted action when the model claims another ([f269a76](https://github.com/dyphn1/Harness-everything/commit/f269a76a9e82b0b8f4eb52745a88e57db724bb45))
* **router:** a topic word no longer makes a request large ([57d5fac](https://github.com/dyphn1/Harness-everything/commit/57d5fac190b0464c3ed371569f300946293251c3)), closes [#673](https://github.com/dyphn1/Harness-everything/issues/673)
* **router:** say when to leave out the status block ([0565c61](https://github.com/dyphn1/Harness-everything/commit/0565c61e5337cc306f52f31a02d38de10546d1f5))
* **router:** treat tickets and an architecture report as topics ([c004293](https://github.com/dyphn1/Harness-everything/commit/c00429326db43e4f5da6e5f76140a2635ecdb91d))

## [1.25.1](https://github.com/dyphn1/Harness-everything/compare/v1.25.0...v1.25.1) (2026-12-24)

### Bug Fixes

* **docs:** count no link back to a parent folder, and check docs/ itself ([ae557d5](https://github.com/dyphn1/Harness-everything/commit/ae557d573f89882e05ce5214c4e2b4dc889a7fab))

## [1.25.0](https://github.com/dyphn1/Harness-everything/compare/v1.24.0...v1.25.0) (2026-12-24)

### Features

* **board:** name a fitting skill on a card and show the next step ([5b4e9a3](https://github.com/dyphn1/Harness-everything/commit/5b4e9a309cd8e1aef6e529ca2fb9ed9ee9641ffe))

### Bug Fixes

* **board:** decide the next step once, for the line and for its record ([119262b](https://github.com/dyphn1/Harness-everything/commit/119262b5ff16e3940c5efe50cfc7a30226465a9a))
* **codex:** survive a lock that a peer install removes during the path check ([37fb66f](https://github.com/dyphn1/Harness-everything/commit/37fb66fcc97bb17ba58e2cc1c136765e23086376)), closes [#722](https://github.com/dyphn1/Harness-everything/issues/722)
* **hooks:** see dangerous options through quotes and backslashes ([2068395](https://github.com/dyphn1/Harness-everything/commit/2068395b699b5cc98e716ce67776c9f94b37a5c3)), closes [#731](https://github.com/dyphn1/Harness-everything/issues/731) [#725](https://github.com/dyphn1/Harness-everything/issues/725)
* **hooks:** treat find and diff as read-only commands ([7654e9f](https://github.com/dyphn1/Harness-everything/commit/7654e9fc2bcc7a92207082058ad3ec12497a510f)), closes [#731](https://github.com/dyphn1/Harness-everything/issues/731)

## [1.24.0](https://github.com/dyphn1/Harness-everything/compare/v1.23.0...v1.24.0) (2026-12-24)

### Features

* **board:** count completed phases and record checks no command can test ([29549a2](https://github.com/dyphn1/Harness-everything/commit/29549a2ccf652b566acfc30a6e591670381ab453))

### Bug Fixes

* **board:** name no test suite for a card closed by confirmation ([214266e](https://github.com/dyphn1/Harness-everything/commit/214266edc832c7fef498d157ad66e8df562f326c))

## [1.23.0](https://github.com/dyphn1/Harness-everything/compare/v1.22.0...v1.23.0) (2026-12-24)

### Features

* **hooks:** deliver the board card and stored lessons on claude code and codex ([95e79e4](https://github.com/dyphn1/Harness-everything/commit/95e79e44b7779a0360e732073a2976719a2d781a)), closes [#732](https://github.com/dyphn1/Harness-everything/issues/732)

### Bug Fixes

* **experience:** keep the windows version check silent ([fa8f206](https://github.com/dyphn1/Harness-everything/commit/fa8f2063f51bff8209ba1aa097c529cddf95730a)), closes [#732](https://github.com/dyphn1/Harness-everything/issues/732)
* **hooks:** keep delivery out of the repository and count each lesson once ([3b4e7ec](https://github.com/dyphn1/Harness-everything/commit/3b4e7ec188370bdfc6ae68e4d8d958d85c01f17d)), closes [#732](https://github.com/dyphn1/Harness-everything/issues/732)
* **hooks:** write no state when a store has nothing usable ([193b7df](https://github.com/dyphn1/Harness-everything/commit/193b7dfb27b500b75346006cd9ba1d52319b0122)), closes [#732](https://github.com/dyphn1/Harness-everything/issues/732)

## [1.22.0](https://github.com/dyphn1/Harness-everything/compare/v1.21.6...v1.22.0) (2026-12-24)

### Features

* **cli:** give v1 the board, sense, exp and recorded verify commands ([1d5e0e6](https://github.com/dyphn1/Harness-everything/commit/1d5e0e6edbf6e1cce5095a1dcb72ee0842214fb1))

### Bug Fixes

* **cli:** leave arguments after the verify delimiter to the command ([6f81f5d](https://github.com/dyphn1/Harness-everything/commit/6f81f5d5a5a4aad139f6e454f294f4bed1a63a4d))

## [1.21.6](https://github.com/dyphn1/Harness-everything/compare/v1.21.5...v1.21.6) (2026-12-23)

### Bug Fixes

* **experience-bootstrap:** keep hiding the old error-handling path in scans ([51b502d](https://github.com/dyphn1/Harness-everything/commit/51b502d66f1a47e9e53c8bf7cdc021a001f30762))

## [1.21.5](https://github.com/dyphn1/Harness-everything/compare/v1.21.4...v1.21.5) (2026-12-23)

## [1.21.4](https://github.com/dyphn1/Harness-everything/compare/v1.21.3...v1.21.4) (2026-12-23)

### Bug Fixes

* **predictor:** retry the state file replace on windows ([8a741e9](https://github.com/dyphn1/Harness-everything/commit/8a741e9f85486e090d1c5f861b4052cbd0847d52)), closes [#725](https://github.com/dyphn1/Harness-everything/issues/725)

## [1.21.3](https://github.com/dyphn1/Harness-everything/compare/v1.21.2...v1.21.3) (2026-12-23)

## [1.21.2](https://github.com/dyphn1/Harness-everything/compare/v1.21.1...v1.21.2) (2026-12-23)

## [1.21.1](https://github.com/dyphn1/Harness-everything/compare/v1.21.0...v1.21.1) (2026-12-23)

## [1.21.0](https://github.com/dyphn1/Harness-everything/compare/v1.20.2...v1.21.0) (2026-12-23)

### Features

* **config:** read the new variable names first, then the old ones ([dd8f45d](https://github.com/dyphn1/Harness-everything/commit/dd8f45dcc17ba5047cf5bc387472e878d47aee98)), closes [#480](https://github.com/dyphn1/Harness-everything/issues/480)
* **doctor:** report old names and replace them on upgrade ([f4f4966](https://github.com/dyphn1/Harness-everything/commit/f4f4966ef9bed5caac0228fc132f66dbe0980f1c)), closes [#480](https://github.com/dyphn1/Harness-everything/issues/480)
* **naming:** ship one map of old and new names ([3f2462e](https://github.com/dyphn1/Harness-everything/commit/3f2462eb02487ea47ef00312165de3f2583fda05)), closes [#480](https://github.com/dyphn1/Harness-everything/issues/480)
* **skills:** find a renamed skill by the old name in its metadata ([32615b2](https://github.com/dyphn1/Harness-everything/commit/32615b29130f6127103ffc5034cfe3ba1c120534)), closes [#480](https://github.com/dyphn1/Harness-everything/issues/480)
* **workflow:** read old and new workflow, profile and memory names ([540cbee](https://github.com/dyphn1/Harness-everything/commit/540cbeecf327b0c71a4a2f637765c65f32a74ff5)), closes [#480](https://github.com/dyphn1/Harness-everything/issues/480)

### Bug Fixes

* **skills:** load the rename map only when agents are installed ([c958dfa](https://github.com/dyphn1/Harness-everything/commit/c958dfa5f5405d61edbca80838c03f53fc3e2bdb)), closes [#480](https://github.com/dyphn1/Harness-everything/issues/480)

## [1.20.2](https://github.com/dyphn1/Harness-everything/compare/v1.20.1...v1.20.2) (2026-12-22)

### Bug Fixes

* **error-ledger:** accept a CRLF checkout of a current index before promotion ([452cdf8](https://github.com/dyphn1/Harness-everything/commit/452cdf858b0f1b28ca577fc6d0f3c1c7083ac5ef)), closes [#712](https://github.com/dyphn1/Harness-everything/issues/712)
* **error-ledger:** point the no-trigger hint at errors-sync --root and fix its grammar ([0d557c0](https://github.com/dyphn1/Harness-everything/commit/0d557c0a7773bd780bfa583bcf24b8b791887613)), closes [#690](https://github.com/dyphn1/Harness-everything/issues/690)
* **error-ledger:** report that a promoted record has no match trigger ([28b8e24](https://github.com/dyphn1/Harness-everything/commit/28b8e24985ac5acac385b0cca0ac5eeb3460e9b5)), closes [#690](https://github.com/dyphn1/Harness-everything/issues/690)
* **errors-sync:** compare index content, not line endings, in --check ([22bea7e](https://github.com/dyphn1/Harness-everything/commit/22bea7e1f94b1f2c27d221db048a4b3ef392baa8)), closes [#712](https://github.com/dyphn1/Harness-everything/issues/712)
* **errors-sync:** say how many ledger records have no match trigger ([7c821b1](https://github.com/dyphn1/Harness-everything/commit/7c821b17482fba2641fa2e869db3d85bdc8ab0f2)), closes [#690](https://github.com/dyphn1/Harness-everything/issues/690)
* **ledger-lesson:** carry lessons for the Claude Code PowerShell tool ([387e2b4](https://github.com/dyphn1/Harness-everything/commit/387e2b45ab1a713a7e09375bcc42ff14ec4e5484)), closes [#690](https://github.com/dyphn1/Harness-everything/issues/690)

## [1.20.1](https://github.com/dyphn1/Harness-everything/compare/v1.20.0...v1.20.1) (2026-12-20)

### Bug Fixes

* **ci:** drop the working-tree drift check that blocked the release ([9badbf6](https://github.com/dyphn1/Harness-everything/commit/9badbf6f073c920e3cd52100cd966d8ebe7ffbdc))
* **ci:** run host distribution parity from the package test, not package.json ([d4c142a](https://github.com/dyphn1/Harness-everything/commit/d4c142a1236424831549f04b6c6f8329b9722535))
* **distribution:** address the [#707](https://github.com/dyphn1/Harness-everything/issues/707) review findings ([883bca1](https://github.com/dyphn1/Harness-everything/commit/883bca1fa0327bc6c14f4f1dd239f2de18bbb4e9))
* **distribution:** fail closed on symlinks in host plugin staging and parity ([4a5b503](https://github.com/dyphn1/Harness-everything/commit/4a5b503cadb62ba547f39b90d195a82a9baf3cbf)), closes [#707](https://github.com/dyphn1/Harness-everything/issues/707) [#706](https://github.com/dyphn1/Harness-everything/issues/706)
* **plugin-sync:** refresh codex compat hooks from a git-subdir source ([b72b55c](https://github.com/dyphn1/Harness-everything/commit/b72b55ca39374028d2ce6c9d3684620b8bde8e89)), closes [#706](https://github.com/dyphn1/Harness-everything/issues/706) [#707](https://github.com/dyphn1/Harness-everything/issues/707)
* **verify-all:** name failed rows and signals next to the summary ([f921cd9](https://github.com/dyphn1/Harness-everything/commit/f921cd904bd09f84f7dda58ab6a2b089932e2d2c)), closes [#index](https://github.com/dyphn1/Harness-everything/issues/index) [#703](https://github.com/dyphn1/Harness-everything/issues/703)

## [1.20.0](https://github.com/dyphn1/Harness-everything/compare/v1.19.0...v1.20.0) (2026-12-19)

### Features

* **codex:** add compact workflow and bounded stop continuation ([39784f5](https://github.com/dyphn1/Harness-everything/commit/39784f5c91af6eef5d51a5f04d1b51559daefadf))

## [1.19.0](https://github.com/dyphn1/Harness-everything/compare/v1.18.2...v1.19.0) (2026-12-19)

### Features

* **agents:** render roles and path rules into each host project dir ([ac571d3](https://github.com/dyphn1/Harness-everything/commit/ac571d33a2b589f837e2f4c4c4a36ea627ccaf6d))

### Bug Fixes

* **agents:** close cross-review findings and keep host issues per host ([17e2298](https://github.com/dyphn1/Harness-everything/commit/17e22984fe0b6341b57d2fa7421cfaba20151929))

## [1.18.2](https://github.com/dyphn1/Harness-everything/compare/v1.18.1...v1.18.2) (2026-12-19)

### Bug Fixes

* **error-ledger:** reject forbidden context in memory sites and prose in process sites ([1a6f989](https://github.com/dyphn1/Harness-everything/commit/1a6f98966c8dc63f359e37970a72e285283bd4b1)), closes [#545](https://github.com/dyphn1/Harness-everything/issues/545) [#541](https://github.com/dyphn1/Harness-everything/issues/541)
* **v2:** focused test witness, Codex hook, fewer false reminders and setup checks ([97fbbec](https://github.com/dyphn1/Harness-everything/commit/97fbbec5798896b3d18d680769eeeffc840f771b))
* **v2:** match covering tests by name segment and keep branch creation from forgiving edits ([e232e86](https://github.com/dyphn1/Harness-everything/commit/e232e860fe8b5991c8fed1eda34ef2936d3fcd7a)), closes [#701](https://github.com/dyphn1/Harness-everything/issues/701)
* **v2:** name the active card accept command in the environment header ([03e6b1b](https://github.com/dyphn1/Harness-everything/commit/03e6b1ba21d50ee02b5ad9a58760d5b946a40974))
* **v2:** re-baseline the stop check only when head moves ([dc0291b](https://github.com/dyphn1/Harness-everything/commit/dc0291b21a0d8b54257b4b535602c2d9fed1c4a9)), closes [#701](https://github.com/dyphn1/Harness-everything/issues/701)

## [1.18.1](https://github.com/dyphn1/Harness-everything/compare/v1.18.0...v1.18.1) (2026-12-19)

### Bug Fixes

* **v2:** quiet the live-session noise in stop, header and failure hooks ([5d776be](https://github.com/dyphn1/Harness-everything/commit/5d776befdf0ca4e812d72f5a31a59437ca8b51fc))

## [1.18.0](https://github.com/dyphn1/Harness-everything/compare/v1.17.0...v1.18.0) (2026-12-19)

### Features

* **v2:** add board verbs, verify --item and board-aware hooks ([ff7d57c](https://github.com/dyphn1/Harness-everything/commit/ff7d57c2195a51f861276e070e853395c95aab75))
* **v2:** add harness CLI (sense, exp, verify) and entry template ([ce9ced2](https://github.com/dyphn1/Harness-everything/commit/ce9ced2074c6a328f6cd83180b89297c9226bccc))
* **v2:** add host-neutral core and Claude Code hook adapter ([5661c6f](https://github.com/dyphn1/Harness-everything/commit/5661c6f4e329b466db4f3a25b0afdfa562ac95b8))
* **v2:** add sense, experience store and address matcher ([1902f8b](https://github.com/dyphn1/Harness-everything/commit/1902f8b40b2ea05ae542c9ba6da35a55e8750b10))
* **v2:** add witness, tree hash and observation log ([291889d](https://github.com/dyphn1/Harness-everything/commit/291889d5c5b3b48a2160824fa2fd5574de4818b8))
* **v2:** add work board storage, derived status and item witness records ([efb92d7](https://github.com/dyphn1/Harness-everything/commit/efb92d7d6369495655540b073ed32ea672c24365))
* **v2:** capture failures in hooks, hint once on repeats, approve drafts with a witness ([a29dc86](https://github.com/dyphn1/Harness-everything/commit/a29dc86970e1ec0780afd6aeb7f86403137bffe7))
* **v2:** fingerprint failures into silent drafts and expire stale experiences ([9e7ea7d](https://github.com/dyphn1/Harness-everything/commit/9e7ea7d2a9e8de6b562dc9975fe5154037b5c85d))
* **v2:** seed repo experiences and replay corpus ([8015865](https://github.com/dyphn1/Harness-everything/commit/8015865e9d53eae38e5d4803e143dae7f0d41536))

### Bug Fixes

* **v2:** deliver failure lessons at prompt time and fingerprint the failing step ([b6f6152](https://github.com/dyphn1/Harness-everything/commit/b6f615215dd3e5087feea427dda17bee294f9b61))
* **v2:** derive item done only from an exact accept run on the current tree ([01f6c97](https://github.com/dyphn1/Harness-everything/commit/01f6c97b4d8c9c80920f75727ddca8df5640cb57))
* **v2:** keep command_not at prompt time and capture tagged failures behind exit 0 ([0d95119](https://github.com/dyphn1/Harness-everything/commit/0d951192eeeb17a1c1374089dcdb88ac17d73fad))
* **v2:** keep the real index mtime on the temporary tree-hash index ([187547f](https://github.com/dyphn1/Harness-everything/commit/187547f880793e0f1079ec9a116c7a379ccb1173))
* **v2:** keep the work board under the harness home, not in the repo ([6d8dd2e](https://github.com/dyphn1/Harness-everything/commit/6d8dd2e7711b235ffc7ed565a6aa1e8930af6578))
* **v2:** keep verify argv intact instead of joining into a shell string ([11b1bff](https://github.com/dyphn1/Harness-everything/commit/11b1bff63cb6cb34db56311923ab745176110c4e))
* **v2:** keep verify argv out of cmd.exe unless a bare command needs it ([6f01b02](https://github.com/dyphn1/Harness-everything/commit/6f01b02b8b18bb50657921ab5414ad4568efcc0d))
* **v2:** redact secrets in drafts, keep the exact diagnostic and honour draft scope ([55dbad7](https://github.com/dyphn1/Harness-everything/commit/55dbad70f6af8725d92fb2308f1618577b7d7e03))
* **v2:** rename the unreleased-heading experience so it is not inventoried as a document ([2769bf4](https://github.com/dyphn1/Harness-everything/commit/2769bf458d277d66dfe75a757e536a10e8ae12f7))
* **v2:** report cwd_rel with forward slashes on every platform ([3f90c48](https://github.com/dyphn1/Harness-everything/commit/3f90c48302daac68323c5daa4fcf42290d89353a))
* **v2:** tell the worker to run the accept command directly in the item view ([cf8497f](https://github.com/dyphn1/Harness-everything/commit/cf8497f3a3e85771c38c2b75df2a33d82c578d78))
* **v2:** tighten test-command witness and repo-relative path matching ([1a42e5f](https://github.com/dyphn1/Harness-everything/commit/1a42e5f36e8619139304c1df7410b0eb611ca5e8))

## [1.17.0](https://github.com/dyphn1/Harness-everything/compare/v1.16.0...v1.17.0) (2026-12-16)

### Features

* **usage:** list up to 50 skills and MCP tools per window by default ([4f8a2d2](https://github.com/dyphn1/Harness-everything/commit/4f8a2d211308d49db31acf10838517e37b2046be))
* **usage:** one-command local console with pinned AgentsView (usage:console, usage:browser) ([3b7d52e](https://github.com/dyphn1/Harness-everything/commit/3b7d52e3279755185b69e4e2477b934d58769bff))
* **usage:** read-only usage adapter and local console shell ([#678](https://github.com/dyphn1/Harness-everything/issues/678), [#679](https://github.com/dyphn1/Harness-everything/issues/679)) ([3cb1f13](https://github.com/dyphn1/Harness-everything/commit/3cb1f13a3c224fcb794e95579ea98da6f37f751c))
* **usage:** scan Hermes skill_view calls as a session-scan host ([#683](https://github.com/dyphn1/Harness-everything/issues/683)) ([255588c](https://github.com/dyphn1/Harness-everything/commit/255588ceae376589fa18af96624f40e8c98f4141))

### Bug Fixes

* **usage:** count codex skill loads only from shell commands and keep hermes tests on the node floor ([0a8960a](https://github.com/dyphn1/Harness-everything/commit/0a8960a921a3d5dbd500f9d1b685dd844c16cb6c))
* **usage:** count exec_command cmds only inside the call and keep quoted operators as words ([6528cd7](https://github.com/dyphn1/Harness-everything/commit/6528cd7342ed4d2472fbadc1dc42b867cb060cef))
* **usage:** count shell and relative SKILL.md reads as skill loads, not edits ([#683](https://github.com/dyphn1/Harness-everything/issues/683)) ([a594c59](https://github.com/dyphn1/Harness-everything/commit/a594c59bceb35245daa9d367e7b53aa46d3156cc))
* **usage:** hold a download response error while the destination file opens ([7e473dc](https://github.com/dyphn1/Harness-everything/commit/7e473dc9577fe1b636e48d2027663472c5779980))
* **usage:** keep the console shell CSP-clean and record the AgentsView v0.51.0 integration ([#678](https://github.com/dyphn1/Harness-everything/issues/678), [#679](https://github.com/dyphn1/Harness-everything/issues/679)) ([0743561](https://github.com/dyphn1/Harness-everything/commit/07435619b70b076f6c4bc8c130d0811fca8d44e3))
* **usage:** keep the console up when the agentsview download cannot be written ([eb5a357](https://github.com/dyphn1/Harness-everything/commit/eb5a35720c37c2b674527b38daf1e37c163e0d52))
* **usage:** make usage:console console-only and keep the console up when agentsview fails to spawn ([9f0920a](https://github.com/dyphn1/Harness-everything/commit/9f0920abca744c70d4dfa5f0932d3323acdfdb59))
* **usage:** read the shell command inside Codex exec tool calls before classifying skill loads ([#683](https://github.com/dyphn1/Harness-everything/issues/683)) ([7dc633e](https://github.com/dyphn1/Harness-everything/commit/7dc633e55a665f59647c1d05827eed095650d7ac))
* **usage:** require the daily series and real calendar days in the console adapter ([5d75bd1](https://github.com/dyphn1/Harness-everything/commit/5d75bd1b1ca3897b30c207357c9cdd23b158b1e1))
* **usage:** scan OpenCode V2 session_part for skill and read tools ([#683](https://github.com/dyphn1/Harness-everything/issues/683)) ([77cfcd7](https://github.com/dyphn1/Harness-everything/commit/77cfcd7179ff3da79f38e0fad221b5bc1503c6b5))
* **usage:** stack console tables full width and show counts as K/M/B ([c687781](https://github.com/dyphn1/Harness-everything/commit/c68778104269d759aaffd3c8e6e3bd98de075130))
* **usage:** stop the exec snippet lexer from looping on an unmatched closer ([7b68d4b](https://github.com/dyphn1/Harness-everything/commit/7b68d4b402a9a25f0f0d10d38a04ae4a9a1e72bc))
* **usage:** validate every summary row and keep agentsview links under the base path ([b736b4d](https://github.com/dyphn1/Harness-everything/commit/b736b4da38de8415cda841c0bfd877edb7ff9e6e))
* **usage:** wait for the agentsview download file to open before streaming ([2d20d4a](https://github.com/dyphn1/Harness-everything/commit/2d20d4ace0c4b2201359a3ba2e1799e19538c3f5))

## [1.16.0](https://github.com/dyphn1/Harness-everything/compare/v1.15.3...v1.16.0) (2026-12-15)

### Features

* **telemetry:** add agent-free cross-agent usage collector and report ([1ca0c4b](https://github.com/dyphn1/Harness-everything/commit/1ca0c4b7b91e2772ff6ae44fd8dc845729785289)), closes [#676](https://github.com/dyphn1/Harness-everything/issues/676)
* **usage:** reconcile with codeburn, scan OpenCode and agy, offline dashboard ([#676](https://github.com/dyphn1/Harness-everything/issues/676)) ([78dafcf](https://github.com/dyphn1/Harness-everything/commit/78dafcf6b245a71ede98581304f82d2f6c0b5253))

### Bug Fixes

* **usage:** address independent acceptance findings ([#676](https://github.com/dyphn1/Harness-everything/issues/676)) ([f5eaf52](https://github.com/dyphn1/Harness-everything/commit/f5eaf5287a9430da1de409016b867fef420c76b2))
* **usage:** avoid dep0190 on windows and skip eperm file-symlink subcases ([#676](https://github.com/dyphn1/Harness-everything/issues/676)) ([a3c0b72](https://github.com/dyphn1/Harness-everything/commit/a3c0b72dad47cedc49056ec9dbc249d1278b740a))
* **usage:** count canonical and Windows skill paths; one snapshot per machine ([#676](https://github.com/dyphn1/Harness-everything/issues/676)) ([e79e230](https://github.com/dyphn1/Harness-everything/commit/e79e23081e6d1bde03e8955dbff1699070aa9a7b))
* **usage:** count rows only inside their source window and keep preserved data's validation ([#676](https://github.com/dyphn1/Harness-everything/issues/676)) ([2ed6c4b](https://github.com/dyphn1/Harness-everything/commit/2ed6c4b44b655b9550b808d3c2cb993c85560970))
* **usage:** honest scan coverage, cross-label last good data, strict --check ([#676](https://github.com/dyphn1/Harness-everything/issues/676)) ([49d9ed3](https://github.com/dyphn1/Harness-everything/commit/49d9ed3044acb5401d91ddd7e05582b2a0516251))
* **usage:** keep twin machines apart and align scan and malformed-data coverage ([#676](https://github.com/dyphn1/Harness-everything/issues/676)) ([72f41e0](https://github.com/dyphn1/Harness-everything/commit/72f41e03f91fca8762501bd3362217e0872779be))
* **usage:** never trust invalid or failed codeburn data; harden scanners ([#676](https://github.com/dyphn1/Harness-everything/issues/676)) ([a75b111](https://github.com/dyphn1/Harness-everything/commit/a75b111884388ed92a2a09e5a9192128ece73c6a))
* **usage:** read errors and unsupported layouts are never a valid zero ([#676](https://github.com/dyphn1/Harness-everything/issues/676)) ([7d03f87](https://github.com/dyphn1/Harness-everything/commit/7d03f87838c87fa470bfdfe41dc056d44be94ab0))
* **usage:** report malformed rows in supported OpenCode databases ([#676](https://github.com/dyphn1/Harness-everything/issues/676)) ([2623e87](https://github.com/dyphn1/Harness-everything/commit/2623e87000998bb5c1deabd392a8c3a1d67efaa0))

## [1.15.3](https://github.com/dyphn1/Harness-everything/compare/v1.15.2...v1.15.3) (2026-12-12)

### Bug Fixes

* **opencode:** keep local-error modules optional and use real flat fixtures ([eaee33e](https://github.com/dyphn1/Harness-everything/commit/eaee33e41c70270a032bb2bb49ee91500c6379ea)), closes [#662](https://github.com/dyphn1/Harness-everything/issues/662)
* **opencode:** reject runtime links that escape the validated artifact ([089f021](https://github.com/dyphn1/Harness-everything/commit/089f02191a1c53abd1c1e8cfc51267f83f453651)), closes [#662](https://github.com/dyphn1/Harness-everything/issues/662)
* **opencode:** resolve the runtime from one validated source or flat artifact ([bfdf8a0](https://github.com/dyphn1/Harness-everything/commit/bfdf8a0fd9d8ee4bd7a58cb23f33911be51a9696)), closes [#662](https://github.com/dyphn1/Harness-everything/issues/662)
* **opencode:** surface an unavailable runtime once per session ([7906c01](https://github.com/dyphn1/Harness-everything/commit/7906c01e2664aa62ab5434ee0603cddb91bf62c2)), closes [#662](https://github.com/dyphn1/Harness-everything/issues/662)

## [1.15.2](https://github.com/dyphn1/Harness-everything/compare/v1.15.1...v1.15.2) (2026-12-12)

### Bug Fixes

* **router:** show step and obligation closeout hints in first-turn context ([114b27e](https://github.com/dyphn1/Harness-everything/commit/114b27edddac9d4e69eaf3c96ee5029560daf166)), closes [#664](https://github.com/dyphn1/Harness-everything/issues/664)
* **workflow:** accept <command> --help for every workflow-disposition subcommand ([79ef649](https://github.com/dyphn1/Harness-everything/commit/79ef649dc5d1aa5644f5a059e133dad11d3fe02f)), closes [#664](https://github.com/dyphn1/Harness-everything/issues/664)
* **workflow:** derive disposition-dependent help flags from the validators ([3e72750](https://github.com/dyphn1/Harness-everything/commit/3e72750703a225be50a4400a328ec412819c8f92)), closes [#664](https://github.com/dyphn1/Harness-everything/issues/664)

## [1.15.1](https://github.com/dyphn1/Harness-everything/compare/v1.15.0...v1.15.1) (2026-12-12)

### Bug Fixes

* **tdd:** keep the skill entry within the waza token budget ([42ba896](https://github.com/dyphn1/Harness-everything/commit/42ba8961089d34114afd58bc984e7e9dbb0a6bfc)), closes [#663](https://github.com/dyphn1/Harness-everything/issues/663)
* **tdd:** name the installed quality-gate command and its references ([5f959f0](https://github.com/dyphn1/Harness-everything/commit/5f959f0e37904fc4384896ff54e8c7f05a4d9714)), closes [#663](https://github.com/dyphn1/Harness-everything/issues/663)

## [1.15.0](https://github.com/dyphn1/Harness-everything/compare/v1.14.0...v1.15.0) (2026-12-08)

### Features

* **router:** route approved-plan execution to an optional implement-plan binding ([0911ebd](https://github.com/dyphn1/Harness-everything/commit/0911ebda21b1275cddd469e4d13be9655986a70a)), closes [#631](https://github.com/dyphn1/Harness-everything/issues/631)
* **router:** route branch handoff to an optional finish-branch binding ([4ab3574](https://github.com/dyphn1/Harness-everything/commit/4ab35743750114c3a1bd58ae41f479a8bada2858))
* **router:** route browser qa requests to an optional browser-qa binding ([d9671b3](https://github.com/dyphn1/Harness-everything/commit/d9671b34b8887a2357dadf66613dc4fb165302dc))
* **router:** route open ideation to an optional ideate binding ([542f632](https://github.com/dyphn1/Harness-everything/commit/542f6329fe0e8dabcef16ab1fd852d723dadb294)), closes [#631](https://github.com/dyphn1/Harness-everything/issues/631)
* **router:** route received review feedback to an optional receive-review binding ([30d730b](https://github.com/dyphn1/Harness-everything/commit/30d730bc7c476533a61a2c22205a8fab5e3398cb))

### Bug Fixes

* **dispatch:** name the code-review checker by skill so harness-everything stays standalone ([3fbc4c9](https://github.com/dyphn1/Harness-everything/commit/3fbc4c99a16142a7d7b04c7da4e99dc9c72024c1))
* **evals:** use the not_contains grader key for browser-qa and finish-branch negatives ([11df1c4](https://github.com/dyphn1/Harness-everything/commit/11df1c4052a15b26a0a2f9a7cae4eba52494bc90))
* **router:** clause-scoped commit intent and bilingual activity signals ([46bd71c](https://github.com/dyphn1/Harness-everything/commit/46bd71cbd77ea6557ee0c1c5ba801ddf866fec96)), closes [#631](https://github.com/dyphn1/Harness-everything/issues/631)
* **router:** keep tdd out of docs-only test wording via per-binding exclusions ([20b1c86](https://github.com/dyphn1/Harness-everything/commit/20b1c862ae26f4b353c290da2a5f3772388fbc11))
* **router:** require plan execution intent for implement-plan, not slicing words alone ([332a08a](https://github.com/dyphn1/Harness-everything/commit/332a08a736b098b535e1d4cb9c497458565146bf))
* **router:** simplify explicit commit intent to commit/提交 with clause-scoped exclusions ([17afdb9](https://github.com/dyphn1/Harness-everything/commit/17afdb983715df498821aeac97b7f60401edb0ca)), closes [#631](https://github.com/dyphn1/Harness-everything/issues/631)
* **skills:** give receive-review a routing-grade description and a resolvable deep dive ([3f587d9](https://github.com/dyphn1/Harness-everything/commit/3f587d927cfcb3e1552c25580b32890103b3f0b8))

## [1.14.0](https://github.com/dyphn1/Harness-everything/compare/v1.13.1...v1.14.0) (2026-12-08)

### Features

* **hooks:** remind raw one-shot runner launches to use the dispatch cli ([148b717](https://github.com/dyphn1/Harness-everything/commit/148b7170e29706c9204a494d60dcbfa95c1608f0))
* **review:** add a v1 json contract and explicit check for review findings ([27c7024](https://github.com/dyphn1/Harness-everything/commit/27c702451c6b266d39426b1dbd68d77314259aa2)), closes [#648](https://github.com/dyphn1/Harness-everything/issues/648)
* **review:** opt-in json findings sidecar in code-review and security-review templates ([6083fde](https://github.com/dyphn1/Harness-everything/commit/6083fde4a41e01cf898d3ef2dafe15eb70fe32ae))
* **review:** render accepted review findings into a fix-packet checklist ([756178b](https://github.com/dyphn1/Harness-everything/commit/756178be71e23eb96c1c8a18084d8a53e2a54090))

### Bug Fixes

* **hooks:** remind redirected runner launches and keep core contract text intact ([e100247](https://github.com/dyphn1/Harness-everything/commit/e1002479d1e72a08c54441246c9e282438d40fd7))
* **review:** accept the optional witness trust assumption from the v1 contract ([a548445](https://github.com/dyphn1/Harness-everything/commit/a548445534dad0887a957df1da84fa4bbab4904d))
* **review:** name the code-review checker by skill instead of a cross-skill path ([dbe18b4](https://github.com/dyphn1/Harness-everything/commit/dbe18b4cd884a586d513d91eff6557922bb7cfc9)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)

## [1.13.1](https://github.com/dyphn1/Harness-everything/compare/v1.13.0...v1.13.1) (2026-12-06)

### Bug Fixes

* **agy:** honour documented stop inputs in the stop gate ([9a6548f](https://github.com/dyphn1/Harness-everything/commit/9a6548f67b3860315499b83cebc2a8b008cfe08e)), closes [#642](https://github.com/dyphn1/Harness-everything/issues/642)

## [1.13.0](https://github.com/dyphn1/Harness-everything/compare/v1.12.2...v1.13.0) (2026-12-06)

### Features

* **self-evolve:** governed durable disposition for persisted lessons ([26038c3](https://github.com/dyphn1/Harness-everything/commit/26038c3771b22d1227d985020999bb2a86156031)), closes [#134](https://github.com/dyphn1/Harness-everything/issues/134) [#633](https://github.com/dyphn1/Harness-everything/issues/633)

### Bug Fixes

* **self-evolve:** match an asserted source exactly in dispositions ([1249a64](https://github.com/dyphn1/Harness-everything/commit/1249a64e964b26ed757a02d53382779cd7720809)), closes [#633](https://github.com/dyphn1/Harness-everything/issues/633)

## [1.12.2](https://github.com/dyphn1/Harness-everything/compare/v1.12.1...v1.12.2) (2026-12-06)

### Bug Fixes

* **dispatch:** classify the agy quota line with a truncation suffix as runner quota ([19d1312](https://github.com/dyphn1/Harness-everything/commit/19d13123dd4c7318ef740b266cd2f1a50d2115b5)), closes [#544](https://github.com/dyphn1/Harness-everything/issues/544)

## [1.12.1](https://github.com/dyphn1/Harness-everything/compare/v1.12.0...v1.12.1) (2026-12-06)

### Bug Fixes

* **router:** keep debug flags out of the diagnose signal and match instability wording ([29d420d](https://github.com/dyphn1/Harness-everything/commit/29d420def5d159f4cba314b046949be0e757d254))

## [1.12.0](https://github.com/dyphn1/Harness-everything/compare/v1.11.0...v1.12.0) (2026-12-06)

### Features

* **code-review:** add a script-derived changed-file and hunk view ([4ec8388](https://github.com/dyphn1/Harness-everything/commit/4ec8388c46bcd3cff4e7e72af9837425245502f6))

### Bug Fixes

* **code-review:** pin the diff options the hunk parser depends on ([0d2fd28](https://github.com/dyphn1/Harness-everything/commit/0d2fd280edefed96ec82067748cbd75c6d693198))
* **code-review:** pin the submodule diff format and sort the file inventory ([a26796b](https://github.com/dyphn1/Harness-everything/commit/a26796bb48e2d3abf09a2611adc6f13b3fb2f00c))

## [1.11.0](https://github.com/dyphn1/Harness-everything/compare/v1.10.0...v1.11.0) (2026-12-06)

### Features

* **router:** route debug and diagnose prompts to an optional diagnose binding ([cac765a](https://github.com/dyphn1/Harness-everything/commit/cac765ab9ccc1ac9f603f1b40713b349f33ddf73)), closes [#631](https://github.com/dyphn1/Harness-everything/issues/631)

## [1.10.0](https://github.com/dyphn1/Harness-everything/compare/v1.9.0...v1.10.0) (2026-12-06)

### Features

* **dispatch:** add ledger snapshot and bounded page reader (e-0032) ([f1f76cc](https://github.com/dyphn1/Harness-everything/commit/f1f76cc5025f9db33470cc2d0615e3d3b65574bd))
* **dispatch:** deliver the error ledger to codex workers as verified pages (e-0032) ([15b52d1](https://github.com/dyphn1/Harness-everything/commit/15b52d1ea03a58d1c3ed156cbd64f638cba0bca2))

## [1.9.0](https://github.com/dyphn1/Harness-everything/compare/v1.8.0...v1.9.0) (2026-12-05)

### Features

* **verify:** run mapped consumer suites with verify:all --affected ([ce382f7](https://github.com/dyphn1/Harness-everything/commit/ce382f7fdb95195ac52105b648bc381b3d1b70d3)), closes [#402](https://github.com/dyphn1/Harness-everything/issues/402)

### Bug Fixes

* **doc-lifecycle:** report post-base paths deleted only in the worktree ([7ae8f1e](https://github.com/dyphn1/Harness-everything/commit/7ae8f1ec76fb039403953f1a88123b575aa062ed)), closes [#618](https://github.com/dyphn1/Harness-everything/issues/618)

## [1.8.0](https://github.com/dyphn1/Harness-everything/compare/v1.7.0...v1.8.0) (2026-12-05)

### Features

* **skills:** add topic-layout skill inventory and layout contract ([0554303](https://github.com/dyphn1/Harness-everything/commit/055430366a654d5e3be255cb4ed6e159364819b9)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)
* **skills:** c2 slice for topic layout ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([97bfedf](https://github.com/dyphn1/Harness-everything/commit/97bfedfe942fd0a65063dba4fc40db28592fb5a3))
* **skills:** c3 slice for topic layout ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([ffbfeff](https://github.com/dyphn1/Harness-everything/commit/ffbfeff6450f2e53d84435961620ab5cb2954d58))
* **skills:** c4a slice for topic layout ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([a585ad1](https://github.com/dyphn1/Harness-everything/commit/a585ad186e2f4848602f0d0c440cf7a390737fff))
* **skills:** fx1 slice for topic layout ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([8d9ce12](https://github.com/dyphn1/Harness-everything/commit/8d9ce12bb062fb430f38abe7c00cbf0a6ad607dd))
* **skills:** pv release admission validates stage providers ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([f511f27](https://github.com/dyphn1/Harness-everything/commit/f511f27308781bb4224e5b931432adbfda2d63f6))
* **skills:** r1 slice for topic layout ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([9de5b0f](https://github.com/dyphn1/Harness-everything/commit/9de5b0f64eebd892781fad71f999b478e419ba54))
* **skills:** r2 explicit bundled binding qualifier ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([4c03ca0](https://github.com/dyphn1/Harness-everything/commit/4c03ca0fbcf384c559f5ffe9217c8a5e43b470d0))
* **skills:** s1 canonical shared editorial guides under documentation ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([bb1b79a](https://github.com/dyphn1/Harness-everything/commit/bb1b79af7ca068624eeeacca31cf13c3f3a0c1e9))
* **skills:** s1l maintenance guide names the to-spec doc-check peer ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([7c6f3c6](https://github.com/dyphn1/Harness-everything/commit/7c6f3c63c11028895dd6d980460a1495b2baef0d))
* **skills:** s2 slice for the documentation topic move ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([8674f27](https://github.com/dyphn1/Harness-everything/commit/8674f2745cd793b76a39c5d9af8292ba1ab6ab9c))
* **skills:** sa slice for the documentation topic move ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([4c0260b](https://github.com/dyphn1/Harness-everything/commit/4c0260b51513f89a6cb5a121d9d1f325d3dd2f07))
* **skills:** se slice for the documentation topic move ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([b05a089](https://github.com/dyphn1/Harness-everything/commit/b05a089af16250de90a746f73984ef15b34f74b2))
* **skills:** sg slice for the documentation topic move ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([c322e73](https://github.com/dyphn1/Harness-everything/commit/c322e73e1aa47d938b01e5efd4eb79ca08345365))
* **skills:** so slice for the documentation topic move ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([587947d](https://github.com/dyphn1/Harness-everything/commit/587947d7ff85353d8243c642f4b56982879709ae))
* **skills:** sp slice for the documentation topic move ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([2490391](https://github.com/dyphn1/Harness-everything/commit/24903917feaebc4cefee940bc09075028d33d1aa))
* **skills:** sr-grill consumer reads the local shared guides ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([63f37f4](https://github.com/dyphn1/Harness-everything/commit/63f37f4de5378ba58bae1883a6d5d384ca0c29dd))
* **skills:** sr-repo consumer reads the local shared guides ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([4faca70](https://github.com/dyphn1/Harness-everything/commit/4faca70473d90d4c7cdefd31523b57d4261c7fc7))
* **skills:** sr-spec consumer reads the local shared guides ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([12ba601](https://github.com/dyphn1/Harness-everything/commit/12ba601f5a99a4d1f00901082c1461c16ca4db50))
* **skills:** sr-tickets consumer reads the local shared guides ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([977f1d8](https://github.com/dyphn1/Harness-everything/commit/977f1d8e7074f0ba9a4c969c55218a7c50dc3306))

### Bug Fixes

* **590:** admit core before returning an inferred artifact layout ([035ae66](https://github.com/dyphn1/Harness-everything/commit/035ae66e1cf155d148443a6d22952277d22c25f2)), closes [#617](https://github.com/dyphn1/Harness-everything/issues/617)
* **590:** admit core under explicit plugin roots and fix windows path oracles ([94a2aa5](https://github.com/dyphn1/Harness-everything/commit/94a2aa5b3585f79e0037793dc04695572f7fb515)), closes [#617](https://github.com/dyphn1/Harness-everything/issues/617)
* **590:** revalidate warm provider candidates and make alias paths physical in tests ([e092ed0](https://github.com/dyphn1/Harness-everything/commit/e092ed03ab7d60410a569215001fbb23bfd976bd)), closes [#617](https://github.com/dyphn1/Harness-everything/issues/617)
* **ci:** fx6 hosted readers follow the topic layout and restore frozen pilot documents ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([c23f9dd](https://github.com/dyphn1/Harness-everything/commit/c23f9dd7bf56006ff5716419304752d97a808128))
* **hooks:** canonicalize workspace roots when correlating runs ([ae77007](https://github.com/dyphn1/Harness-everything/commit/ae77007ed7395bc344adf0d79d4d32517de86113))
* **skills:** add skill-root location rule and fail-closed self-regression ([6d35c20](https://github.com/dyphn1/Harness-everything/commit/6d35c20c2750a882955f5b5e23c17e523796ba33))
* **skills:** f round-2 repair for topic layout ([169266f](https://github.com/dyphn1/Harness-everything/commit/169266ff35dc66fce1e8633d3113813806e50ef3)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)
* **skills:** fa1 round-2 correction on pr 617 ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([980e7eb](https://github.com/dyphn1/Harness-everything/commit/980e7ebc35422d702d0ae5c79af882b5b7e4c4a4))
* **skills:** fa2 round-2 correction on pr 617 ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([36caa1c](https://github.com/dyphn1/Harness-everything/commit/36caa1ceecedd31c01572a1cd54a693636202c7a))
* **skills:** fb3 round-2 correction on pr 617 ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([3b3405f](https://github.com/dyphn1/Harness-everything/commit/3b3405fbf96d63b9873323b53e67f96440f102a2))
* **skills:** fb3b fail-closed artifact classification in the legacy fallback ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([a7506a6](https://github.com/dyphn1/Harness-everything/commit/a7506a6f9b2bab030e0b2e8c56c6513a0bea5222))
* **skills:** fb4 round-2 correction on pr 617 ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([48bfba7](https://github.com/dyphn1/Harness-everything/commit/48bfba7cc9dd57face24ff7f711d017ed7a01e9c))
* **skills:** fx3 release admission names an unavailable provider validator ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([f4309b5](https://github.com/dyphn1/Harness-everything/commit/f4309b528b51e120c7eda1fc2082296d93f4bde6))
* **skills:** fx5 reject conflicting cross-list binding declarations ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([28efc41](https://github.com/dyphn1/Harness-everything/commit/28efc412496d33a7582506e3b1b7798c56717afc))
* **skills:** g round-2 repair for topic layout ([a60ab57](https://github.com/dyphn1/Harness-everything/commit/a60ab57a177da5faf465004e643c38237fb91cfc)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)
* **skills:** hf copied-alone help paths no longer load absent peers ([#590](https://github.com/dyphn1/Harness-everything/issues/590)) ([3fd1458](https://github.com/dyphn1/Harness-everything/commit/3fd1458fd15e5d310653dd5ea6534b33f3ec3933))
* **skills:** round-3 l repair for topic layout ([c6bfe2e](https://github.com/dyphn1/Harness-everything/commit/c6bfe2e8b3764a4249f165fe70f6e9f2d6f88064)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)
* **skills:** round-3 t1a repair for topic layout ([b6c8af4](https://github.com/dyphn1/Harness-everything/commit/b6c8af4b0f1f2399b76cfa9e59f41e0735774d6b)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)
* **skills:** round-3 t1b1 repair for topic layout ([79068f3](https://github.com/dyphn1/Harness-everything/commit/79068f3376fcccde6abeabcf94bbb7058027df2b)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)
* **skills:** round-3 t1b2 repair for topic layout ([7b349d0](https://github.com/dyphn1/Harness-everything/commit/7b349d0f813d3e92711579dff683340ecbfe937f)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)
* **skills:** round-3 t2 repair for topic layout ([77652d9](https://github.com/dyphn1/Harness-everything/commit/77652d9e31219394ea286d56bbda4188487869fd)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)
* **skills:** round-3 t3a1 repair for topic layout ([6da2d4c](https://github.com/dyphn1/Harness-everything/commit/6da2d4c485c51f488892d829198e871529c6c28c)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)
* **skills:** round-3 t3a2 repair for topic layout ([f2547c5](https://github.com/dyphn1/Harness-everything/commit/f2547c5e5e6286fcd68fc310dd24c15eed0153bf)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)
* **skills:** round-3 t3b repair for topic layout ([fcc5c9f](https://github.com/dyphn1/Harness-everything/commit/fcc5c9f98c8691cfdd08cfb098de5d1c9687cf2e)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)
* **skills:** round-4 r4-fx repair for topic layout ([26bfc70](https://github.com/dyphn1/Harness-everything/commit/26bfc705480032b21223716f7514d37b378231cc)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)
* **skills:** round-4 r4-h repair for topic layout ([66ffd8e](https://github.com/dyphn1/Harness-everything/commit/66ffd8ec6f24977af88d4d0e5dffac1b9d7cf320)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)
* **skills:** round-4 r4-l repair for topic layout ([771278b](https://github.com/dyphn1/Harness-everything/commit/771278b8215189e4129590b127fe5af4af83a5b4)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)
* **skills:** round-4 r4-p repair for topic layout ([4db9876](https://github.com/dyphn1/Harness-everything/commit/4db9876f047f17e4b6118159ac35efd2740f10b6)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)
* **skills:** round-4 r4-w repair for topic layout ([b50295e](https://github.com/dyphn1/Harness-everything/commit/b50295e771a79a9f72d5b23e1eb95f5e507e67b3)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)
* **skills:** round-4 r4-w2 repair for topic layout ([b0259a1](https://github.com/dyphn1/Harness-everything/commit/b0259a1aac6ffd7b27105d91d5b077b9594e8758)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)
* **skills:** round-4 test residue for topic layout ([4ca41ff](https://github.com/dyphn1/Harness-everything/commit/4ca41ff8e3412527b2e2ca19475429e49b75aa97)), closes [#590](https://github.com/dyphn1/Harness-everything/issues/590)

## [1.7.0](https://github.com/dyphn1/Harness-everything/compare/v1.6.3...v1.7.0) (2026-12-04)

### Features

* **dispatch:** read runner limits from a profile file, add explain and lint ([de2dd04](https://github.com/dyphn1/Harness-everything/commit/de2dd0483fb9a94ea9071e30a600681f161e8550)), closes [#610](https://github.com/dyphn1/Harness-everything/issues/610)
* **dispatch:** ship the runner-limits cli inside the entry skill ([effe277](https://github.com/dyphn1/Harness-everything/commit/effe277002d70a2270a1ec9c89ebc1a9eefa378a)), closes [#610](https://github.com/dyphn1/Harness-everything/issues/610) [#610](https://github.com/dyphn1/Harness-everything/issues/610)
* **workflow:** report every stage-spec gap in one pass with unavailable fields ([1188182](https://github.com/dyphn1/Harness-everything/commit/1188182bc322717ff6c7174f92cf45e9f5d22879)), closes [#437](https://github.com/dyphn1/Harness-everything/issues/437) [#590](https://github.com/dyphn1/Harness-everything/issues/590) [#440](https://github.com/dyphn1/Harness-everything/issues/440) [#437](https://github.com/dyphn1/Harness-everything/issues/437)

### Bug Fixes

* **system-one:** serialize shared history appends across processes ([bb700f2](https://github.com/dyphn1/Harness-everything/commit/bb700f2e750d021198e469e2517fe45c48ecd704)), closes [#459](https://github.com/dyphn1/Harness-everything/issues/459) [#459](https://github.com/dyphn1/Harness-everything/issues/459)
* **workflow:** check parallel overlap on validated write-set paths only ([fe4b9c1](https://github.com/dyphn1/Harness-everything/commit/fe4b9c1b9ce17295d9c251000498e537e4e26661)), closes [#440](https://github.com/dyphn1/Harness-everything/issues/440)

## [1.6.3](https://github.com/dyphn1/Harness-everything/compare/v1.6.2...v1.6.3) (2026-12-04)

### Bug Fixes

* **harness-everything:** make the skill directory self-contained ([6dce0e8](https://github.com/dyphn1/Harness-everything/commit/6dce0e8066a8c56fdf5db1834715164db20d49b7)), closes [#604](https://github.com/dyphn1/Harness-everything/issues/604) [#604](https://github.com/dyphn1/Harness-everything/issues/604)

## [1.6.2](https://github.com/dyphn1/Harness-everything/compare/v1.6.1...v1.6.2) (2026-12-04)

### Bug Fixes

* **behavioral-evals:** keep historical evidence working after the case rename ([cdd2283](https://github.com/dyphn1/Harness-everything/commit/cdd22839ec2ebefaf3dc6bee82b128dd04d8a138)), closes [#605](https://github.com/dyphn1/Harness-everything/issues/605)
* **behavioral-evals:** rename two cases to match their ids ([e2243ff](https://github.com/dyphn1/Harness-everything/commit/e2243fffe781f7dac3d0d115fea4aad89ff3e477)), closes [#605](https://github.com/dyphn1/Harness-everything/issues/605)
* **behavioral-evals:** validate the replay case id before building the command ([0cb1a8e](https://github.com/dyphn1/Harness-everything/commit/0cb1a8e6db92fb79bf64a4bfc865222989ea16eb)), closes [#605](https://github.com/dyphn1/Harness-everything/issues/605)

## [1.6.1](https://github.com/dyphn1/Harness-everything/compare/v1.6.0...v1.6.1) (2026-12-04)

### Bug Fixes

* **behavioral-evals:** run opencode v2 arms standalone without --dir ([8a2e081](https://github.com/dyphn1/Harness-everything/commit/8a2e081b802041011b8920c8851aa65e79c8fdd0)), closes [#597](https://github.com/dyphn1/Harness-everything/issues/597)
* **dispatch:** restore the human diagnostic length cap ([70d1f58](https://github.com/dyphn1/Harness-everything/commit/70d1f58b384891e399cf282d9fd0aa9da6882a79)), closes [#466](https://github.com/dyphn1/Harness-everything/issues/466)
* **system-one:** expose reference-only options only through diagnostics ([eca770f](https://github.com/dyphn1/Harness-everything/commit/eca770f0579a2e73d12ec4ea7cc29122e00b6657)), closes [#443](https://github.com/dyphn1/Harness-everything/issues/443) [#443](https://github.com/dyphn1/Harness-everything/issues/443)
* **system-one:** report the active trend as unknown without active identity ([62fce2c](https://github.com/dyphn1/Harness-everything/commit/62fce2cc4df85d7478603d47eac04db4b0bca08d)), closes [#443](https://github.com/dyphn1/Harness-everything/issues/443) [#443](https://github.com/dyphn1/Harness-everything/issues/443)

## [1.6.0](https://github.com/dyphn1/Harness-everything/compare/v1.5.4...v1.6.0) (2026-12-04)

### Features

* **repo:** professionalize public docs, CLI version flag, policies, and community templates ([#592](https://github.com/dyphn1/Harness-everything/issues/592)) ([0df4f90](https://github.com/dyphn1/Harness-everything/commit/0df4f900a9e1c021d7a69992fc80f07f6f0b7075)), closes [#591](https://github.com/dyphn1/Harness-everything/issues/591) [package.json#version](https://github.com/dyphn1/package.json/issues/version) [#591](https://github.com/dyphn1/Harness-everything/issues/591)

### Bug Fixes

* **action-gate:** defer scoped codex create_issue to host ([039aa50](https://github.com/dyphn1/Harness-everything/commit/039aa508be593a321bb666cb6cae4eb5c4e2aeee)), closes [#508](https://github.com/dyphn1/Harness-everything/issues/508)
* **action-gate:** restrict codex create_issue deferral to confirmed github tools ([30e0393](https://github.com/dyphn1/Harness-everything/commit/30e03939594f55113db548364b5fa00bbe2c7d51)), closes [#508](https://github.com/dyphn1/Harness-everything/issues/508) [#603](https://github.com/dyphn1/Harness-everything/issues/603)
* **opencode:** bind observations to delivered prompts ([fac4faa](https://github.com/dyphn1/Harness-everything/commit/fac4faa14dfda00dc731da06edf68ff2e5c02421))
* **opencode:** require durable ordering for turn observations ([62c354a](https://github.com/dyphn1/Harness-everything/commit/62c354a056f01e02f0647678d2c69d7cfb404518))

## [1.5.4](https://github.com/dyphn1/Harness-everything/compare/v1.5.3...v1.5.4) (2026-12-02)

### Bug Fixes

* **system-one:** unify version ID validation ([678a84b](https://github.com/dyphn1/Harness-everything/commit/678a84b6315bdaecb738efa86d55a5c5773ea310))

## [1.5.3](https://github.com/dyphn1/Harness-everything/compare/v1.5.2...v1.5.3) (2026-12-01)

### Bug Fixes

* **dispatch:** report cache-inclusive token budgets ([b8667c7](https://github.com/dyphn1/Harness-everything/commit/b8667c733958f8ec3e3763f1c77aa0721cb16db9)), closes [#466](https://github.com/dyphn1/Harness-everything/issues/466)

## [1.5.2](https://github.com/dyphn1/Harness-everything/compare/v1.5.1...v1.5.2) (2026-12-01)

### Bug Fixes

* **reports:** reject padded finalized status lines ([1b4963c](https://github.com/dyphn1/Harness-everything/commit/1b4963c6ee2b3ec8c4f9b8237c720a6339e56202)), closes [#542](https://github.com/dyphn1/Harness-everything/issues/542)
* **router:** honor fable quote boundaries and negation ([bdd4e44](https://github.com/dyphn1/Harness-everything/commit/bdd4e44d62becc104385b72ab5f2ba4baedd9f72)), closes [#558](https://github.com/dyphn1/Harness-everything/issues/558)

## [1.5.1](https://github.com/dyphn1/Harness-everything/compare/v1.5.0...v1.5.1) (2026-12-01)

### Bug Fixes

* **system-one:** bind resume evidence for every new-cycle candidate ([fb39d9b](https://github.com/dyphn1/Harness-everything/commit/fb39d9bdbdbc2a68ebf92ee7064c878ae4d0a2ab)), closes [#572](https://github.com/dyphn1/Harness-everything/issues/572)
* **system-one:** label fit, oof and holdout nll by source ([46f7c5f](https://github.com/dyphn1/Harness-everything/commit/46f7c5faa0bff64e7c28ba9e45c18571b3547350)), closes [#571](https://github.com/dyphn1/Harness-everything/issues/571)
* **system-one:** run the layer fitter under the rss guard ([e4c2a2c](https://github.com/dyphn1/Harness-everything/commit/e4c2a2c48a4db028781e8b8219485042933f794e)), closes [#571](https://github.com/dyphn1/Harness-everything/issues/571)

## [1.5.0](https://github.com/dyphn1/Harness-everything/compare/v1.4.0...v1.5.0) (2026-12-01)

### Features

* **system-one:** [#567](https://github.com/dyphn1/Harness-everything/issues/567) pipeline fits the h layer with out-of-fold calibration and packages it ([35903ee](https://github.com/dyphn1/Harness-everything/commit/35903ee566630f412d2258dc62ca3a1b93acb305))
* **system-one:** [#567](https://github.com/dyphn1/Harness-everything/issues/567) runtime verifies and applies the per-stage echl h layer ([2294159](https://github.com/dyphn1/Harness-everything/commit/2294159499810471794b46a28eea9352c60b2d79))

### Bug Fixes

* **system-one:** a new-cycle stage completes only with a validated fit outcome ([ac802b7](https://github.com/dyphn1/Harness-everything/commit/ac802b7fc70a5d740608b1f4af91fdd80c56ed44))
* **system-one:** bind the checkpoint config bytes to the fit evidence ([9cd2b4d](https://github.com/dyphn1/Harness-everything/commit/9cd2b4de762ccdf3827575cadcfbb9308a962257))
* **system-one:** fitter reads labels through the trainer and guards base nll parity ([46a1fce](https://github.com/dyphn1/Harness-everything/commit/46a1fce5964bb40d962f41b9b715c2cb28170eca))
* **system-one:** keep the unlayered curves contract while checking layered provenance ([2a4a9ee](https://github.com/dyphn1/Harness-everything/commit/2a4a9eedec2d188e42d6155f82f8c18173c643a1))
* **system-one:** layered oof calibration uses one h score space ([50b6360](https://github.com/dyphn1/Harness-everything/commit/50b63600200157d0c646bc8b2f636a8b077aff2b))
* **system-one:** load the layer module by path so file-loaded adapters import it ([457c60a](https://github.com/dyphn1/Harness-everything/commit/457c60a2174d716a59add1ebc765996815604949))
* **system-one:** load the layer module without writing bytecode into the shipped tree ([476542e](https://github.com/dyphn1/Harness-everything/commit/476542e799207f73d36df513502cd584ec9126fc))

### Performance Improvements

* **system-one:** build the layer knn index once at load, not per request ([73f54db](https://github.com/dyphn1/Harness-everything/commit/73f54dbf78816d3a2e63c958675c5eb567a8b291))

## [1.4.0](https://github.com/dyphn1/Harness-everything/compare/v1.3.2...v1.4.0) (2026-11-29)

### Features

* **system-one:** add colab launcher for the train stage ([e7e45fd](https://github.com/dyphn1/Harness-everything/commit/e7e45fd47447259b608eedb56be5fc411f9a1cbb)), closes [#563](https://github.com/dyphn1/Harness-everything/issues/563)
* **system-one:** add trainer device selection for gpu training ([a5bafd1](https://github.com/dyphn1/Harness-everything/commit/a5bafd1b5404dcd0510d81cc7b1d2f1efcb57244)), closes [#563](https://github.com/dyphn1/Harness-everything/issues/563)

### Bug Fixes

* **system-one:** lift colab exec silence limit for training stages ([573c451](https://github.com/dyphn1/Harness-everything/commit/573c4512c93ead714092bd0cc35205bb3118a035))
* **system-one:** publish colab stages atomically and bind remote status ([47f29df](https://github.com/dyphn1/Harness-everything/commit/47f29dfc7b4f58f0a9a07bc115c55e8589b3425f)), closes [#563](https://github.com/dyphn1/Harness-everything/issues/563)
* **system-one:** verify colab stage success from downloaded status ([8fd8baa](https://github.com/dyphn1/Harness-everything/commit/8fd8baa5d1d95c83bfba46588f20ce1d77050b39)), closes [#563](https://github.com/dyphn1/Harness-everything/issues/563)

## [1.3.2](https://github.com/dyphn1/Harness-everything/compare/v1.3.1...v1.3.2) (2026-11-28)

### Bug Fixes

* **router:** decide fable directives by clause position and scope prohibitions ([#332](https://github.com/dyphn1/Harness-everything/issues/332)) ([000dbb1](https://github.com/dyphn1/Harness-everything/commit/000dbb16c9d4bd74612ce00791bc76a7d3f1a7e3))
* **router:** separate politeness prefixes from fable directive verbs ([#332](https://github.com/dyphn1/Harness-everything/issues/332)) ([0e488da](https://github.com/dyphn1/Harness-everything/commit/0e488da18c705964ee6a969256c9d48cecb2ca9c))
* **router:** treat a fable mention or negation as no fable request ([#332](https://github.com/dyphn1/Harness-everything/issues/332)) ([3b8b371](https://github.com/dyphn1/Harness-everything/commit/3b8b3710c56040347dc36f3576e1e04e4a3760ca))

## [1.3.1](https://github.com/dyphn1/Harness-everything/compare/v1.3.0...v1.3.1) (2026-11-28)

## [1.3.0](https://github.com/dyphn1/Harness-everything/compare/v1.2.2...v1.3.0) (2026-11-26)

### Features

* **dispatch:** agy runner adapter for c8 ([c4bf60c](https://github.com/dyphn1/Harness-everything/commit/c4bf60c91380a67eea88070e67c1409e9dc33c5c)), closes [#466](https://github.com/dyphn1/Harness-everything/issues/466)
* **dispatch:** managed c8 gate assignment refuses sandboxed verify:all ([a7365bf](https://github.com/dyphn1/Harness-everything/commit/a7365bf189bb4823ef74424ee3db260c840a22bd)), closes [#466](https://github.com/dyphn1/Harness-everything/issues/466)
* **dispatch:** managed c8 per-attempt tmpdir with evidence retention ([37d070e](https://github.com/dyphn1/Harness-everything/commit/37d070e081d31b8e5bd5431d1c78b83326266494)), closes [#466](https://github.com/dyphn1/Harness-everything/issues/466)
* **dispatch:** per-pool admission cap for managed c8 ([c30a506](https://github.com/dyphn1/Harness-everything/commit/c30a5068d72b2f029ebf3263c005ab15fa3d9c5f)), closes [#466](https://github.com/dyphn1/Harness-everything/issues/466)
* **error-ledger-bootstrap:** classify memory lessons by feedback metadata and cues ([ec57a8e](https://github.com/dyphn1/Harness-everything/commit/ec57a8e2ae9339f007881044e82fd4e5e973855a)), closes [#486](https://github.com/dyphn1/Harness-everything/issues/486)
* **error-ledger-bootstrap:** discover claude memory via the memory index and main worktree ([406a85c](https://github.com/dyphn1/Harness-everything/commit/406a85c2c61fd081a8030276ac383b984453824b)), closes [#486](https://github.com/dyphn1/Harness-everything/issues/486)
* **error-ledger-bootstrap:** verified tracked-file sites for memory leads ([758bf98](https://github.com/dyphn1/Harness-everything/commit/758bf98ed4a6e042762646cc4e48f13835c78eee)), closes [#486](https://github.com/dyphn1/Harness-everything/issues/486)
* **error-ledger-oracle:** optional digest-bound labels for candidate precision ([5fe332e](https://github.com/dyphn1/Harness-everything/commit/5fe332e20d654258294b40d12bd09c71cfef1010)), closes [#484](https://github.com/dyphn1/Harness-everything/issues/484)
* **error-ledger-oracle:** process view with exact signature links ([3d499c6](https://github.com/dyphn1/Harness-everything/commit/3d499c6c56a7347f638c29cb44adac29ccca0381)), closes [#484](https://github.com/dyphn1/Harness-everything/issues/484) [#485](https://github.com/dyphn1/Harness-everything/issues/485)

### Bug Fixes

* **dispatch:** classify the live agy quota pair as runner quota ([af1b510](https://github.com/dyphn1/Harness-everything/commit/af1b510450bcc58841f7925716b512379f4d1610)), closes [#544](https://github.com/dyphn1/Harness-everything/issues/544)
* **dispatch:** treat stale admission slots as occupied and harden c8 path checks ([3d5d615](https://github.com/dyphn1/Harness-everything/commit/3d5d615433e87fe67a5d90c4e6fd921b76b10ed0)), closes [#466](https://github.com/dyphn1/Harness-everything/issues/466)
* **error-ledger-bootstrap:** empty typed metadata and wrapped-suffix memory sites ([40d4cee](https://github.com/dyphn1/Harness-everything/commit/40d4cee504167637c74f8d888630edb42e41976e)), closes [#486](https://github.com/dyphn1/Harness-everything/issues/486)
* **report:** accept trailing ascii whitespace on raw codex status line ([d0c81a2](https://github.com/dyphn1/Harness-everything/commit/d0c81a208fe660f416c4ccfb4e5b6a1cb2979619)), closes [#498](https://github.com/dyphn1/Harness-everything/issues/498) [#437](https://github.com/dyphn1/Harness-everything/issues/437) [#441](https://github.com/dyphn1/Harness-everything/issues/441)
* **report:** keep alias rejection when the inode is zero ([3c31063](https://github.com/dyphn1/Harness-everything/commit/3c31063d62c53bbc4df192e996c25a4b85ac052c)), closes [#548](https://github.com/dyphn1/Harness-everything/issues/548)
* **windows:** compare file identities with bigint stats ([d3cd874](https://github.com/dyphn1/Harness-everything/commit/d3cd874b5a7984f63260150fc7b274ca94aadda8)), closes [#548](https://github.com/dyphn1/Harness-everything/issues/548)

## [1.2.2](https://github.com/dyphn1/Harness-everything/compare/v1.2.1...v1.2.2) (2026-11-26)

### Bug Fixes

* **agy:** avoid false windows shell edit tracking ([8e611ce](https://github.com/dyphn1/Harness-everything/commit/8e611ce288719729d6de1dc08b1ffe46aee87478))
* **distribution:** include the portable manifest in the public skills bundle ([b52d1da](https://github.com/dyphn1/Harness-everything/commit/b52d1daa59eb91ff9218853be9858e5ccc977bc3))
* **router:** explain null workflow labels for deferred routing ([a6339a5](https://github.com/dyphn1/Harness-everything/commit/a6339a5d3e6219c588ccab50dbc9f146c3ef3462))

## [1.2.1](https://github.com/dyphn1/Harness-everything/compare/v1.2.0...v1.2.1) (2026-11-26)

### Bug Fixes

* **errors:** drop the claude exit-code wrapper from generic signatures ([#527](https://github.com/dyphn1/Harness-everything/issues/527)) ([c221b73](https://github.com/dyphn1/Harness-everything/commit/c221b73ac0fb819b4da9a5120ecf16db00ddeae0)), closes [#526](https://github.com/dyphn1/Harness-everything/issues/526)
* **errors:** reject cross-kind provisional ids and unscoped store reads ([#527](https://github.com/dyphn1/Harness-everything/issues/527)) ([e33ce07](https://github.com/dyphn1/Harness-everything/commit/e33ce07e817a6598bb93af371316656af7ce5f7f)), closes [#498](https://github.com/dyphn1/Harness-everything/issues/498)

## [1.2.0](https://github.com/dyphn1/Harness-everything/compare/v1.1.1...v1.2.0) (2026-11-25)

### Features

* **error-ledger-bootstrap:** bind local-store leads at promotion ([#498](https://github.com/dyphn1/Harness-everything/issues/498)) ([19f3b57](https://github.com/dyphn1/Harness-everything/commit/19f3b574613725819698558dc363ade2b890a036))
* **error-ledger-bootstrap:** opt-in local-store scan source ([#498](https://github.com/dyphn1/Harness-everything/issues/498)) ([6ef61ae](https://github.com/dyphn1/Harness-everything/commit/6ef61ae3f4209f380d41529ef7d078931bbe05fd)), closes [#496](https://github.com/dyphn1/Harness-everything/issues/496)

### Bug Fixes

* **error-ledger-bootstrap:** exclude provisional id collisions, check reader contract ([#498](https://github.com/dyphn1/Harness-everything/issues/498)) ([17a28db](https://github.com/dyphn1/Harness-everything/commit/17a28dba01bf91424a243ac9cea60bf0b751d9e3))

## [1.1.1](https://github.com/dyphn1/Harness-everything/compare/v1.1.0...v1.1.1) (2026-11-25)

### Bug Fixes

* **agy:** exclude sphinx make-mode help from verification ([9cb27dc](https://github.com/dyphn1/Harness-everything/commit/9cb27dcb83225c1dfdac0f4f0deb53a27ae6df44))
* **agy:** require grounded windows verification evidence ([#525](https://github.com/dyphn1/Harness-everything/issues/525)) ([1427391](https://github.com/dyphn1/Harness-everything/commit/1427391ead664e716caa6a3f16f9705033fda024))
* **agy:** support windows verifiers and readonly powershell ([#516](https://github.com/dyphn1/Harness-everything/issues/516)) ([7b3b4d9](https://github.com/dyphn1/Harness-everything/commit/7b3b4d9d8c206ef347dddd7505a9120d0f665472))

## [1.1.0](https://github.com/dyphn1/Harness-everything/compare/v1.0.1...v1.1.0) (2026-11-25)

### Features

* **errors:** add the local error store and provisional lesson cli ([#496](https://github.com/dyphn1/Harness-everything/issues/496)) ([7c220a1](https://github.com/dyphn1/Harness-everything/commit/7c220a18d0eb5630e8a9c49fedeb67a97a9806f3))
* **hooks:** capture claude bash failures and deliver provisional lessons ([#496](https://github.com/dyphn1/Harness-everything/issues/496)) ([b6ba4bc](https://github.com/dyphn1/Harness-everything/commit/b6ba4bc5804d57ea420603ace51eabe8fa178092))
* **hooks:** capture codex and opencode shell failures and deliver provisional lessons ([#496](https://github.com/dyphn1/Harness-everything/issues/496)) ([5cddd27](https://github.com/dyphn1/Harness-everything/commit/5cddd272ae59caf9cfa6872076ed6646beabd372))
* **hooks:** share the ledger match validator and add a read-only repo match peek ([#496](https://github.com/dyphn1/Harness-everything/issues/496)) ([a1c6c9a](https://github.com/dyphn1/Harness-everything/commit/a1c6c9a905c6195e428897ce33011cb364ac443e)), closes [#518](https://github.com/dyphn1/Harness-everything/issues/518)

### Bug Fixes

* **errors:** prefer newest provisional lessons and tighten the local error cli ([#496](https://github.com/dyphn1/Harness-everything/issues/496)) ([7bcc66d](https://github.com/dyphn1/Harness-everything/commit/7bcc66d3d127198e049a2a2115eac052e7662aaa))
* **errors:** redact full authorization values and expire local records on read ([#496](https://github.com/dyphn1/Harness-everything/issues/496)) ([0dfaae2](https://github.com/dyphn1/Harness-everything/commit/0dfaae299bb4ca6a29c3ecfcc207fd1341640951))

## [1.0.1](https://github.com/dyphn1/Harness-everything/compare/v1.0.0...v1.0.1) (2026-11-24)

### Bug Fixes

* **agy:** bound stop continuation per work revision and normalize post-tool outcomes ([#516](https://github.com/dyphn1/Harness-everything/issues/516)) ([0fd30f5](https://github.com/dyphn1/Harness-everything/commit/0fd30f5f841212495b6278778e541f5e439093b6))
* **hooks:** match ledger lessons through pipelines and plain redirects ([#518](https://github.com/dyphn1/Harness-everything/issues/518)) ([509e010](https://github.com/dyphn1/Harness-everything/commit/509e01014bfcf8c2b7f3b6071ecf921860d50083))

## [1.0.0](https://github.com/dyphn1/Harness-everything/compare/v0.58.0...v1.0.0) (2026-11-24)

### ⚠ BREAKING CHANGES

* **opencode:** OpenCode 1.x / the V1 HarnessEnforcement named export is no longer supported.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RPz4xUrN12wGoL19istZUE

### Features

* **opencode:** support only the OpenCode V2 plugin API ([#453](https://github.com/dyphn1/Harness-everything/issues/453)) ([db1a7d5](https://github.com/dyphn1/Harness-everything/commit/db1a7d5f3089dfeb6069d341c60d56683cbbd425))

## [0.58.0](https://github.com/dyphn1/Harness-everything/compare/v0.57.4...v0.58.0) (2026-11-23)

### Features

* **plugin:** add native antigravity plugin and lifecycle hooks ([#513](https://github.com/dyphn1/Harness-everything/issues/513)) ([2c9cd88](https://github.com/dyphn1/Harness-everything/commit/2c9cd881c18ca3e72bcd79b9493cfb5761196022)), closes [#510](https://github.com/dyphn1/Harness-everything/issues/510)

## [0.57.4](https://github.com/dyphn1/Harness-everything/compare/v0.57.3...v0.57.4) (2026-11-22)

### Bug Fixes

* **action-gate:** defer routine codex issue comments and completed closes ([6cdbb10](https://github.com/dyphn1/Harness-everything/commit/6cdbb108aa5c5d565abe04f9d4bf2dfd1b264448)), closes [#508](https://github.com/dyphn1/Harness-everything/issues/508)
* **action-gate:** keep ownerless issue repository selectors gated ([a82d2a8](https://github.com/dyphn1/Harness-everything/commit/a82d2a81787600bb96c19bdb606f6af482ee6421))

## [0.57.3](https://github.com/dyphn1/Harness-everything/compare/v0.57.2...v0.57.3) (2026-11-22)

### Bug Fixes

* **opencode:** deliver ledger lessons for the live v2 shell tool ([d74ca22](https://github.com/dyphn1/Harness-everything/commit/d74ca22021ccb41b6877d6eaa6673f6af61cfe65)), closes [#509](https://github.com/dyphn1/Harness-everything/issues/509)

## [0.57.2](https://github.com/dyphn1/Harness-everything/compare/v0.57.1...v0.57.2) (2026-11-22)

### Bug Fixes

* **ledger:** match bounded compound commit commands ([3d513ec](https://github.com/dyphn1/Harness-everything/commit/3d513ec32ae1b31068bb208d79535277bc494b03))
* **ledger:** require a known command outcome ([572b065](https://github.com/dyphn1/Harness-everything/commit/572b065bd5977d97d385b19714af85307cf5f63f))

## [0.57.1](https://github.com/dyphn1/Harness-everything/compare/v0.57.0...v0.57.1) (2026-11-22)

### Bug Fixes

* **ledger:** accept empty git config values ([6788ab7](https://github.com/dyphn1/Harness-everything/commit/6788ab7be7e31ee1dde84e8cddd8c96826cf4113))

## [0.57.0](https://github.com/dyphn1/Harness-everything/compare/v0.56.1...v0.57.0) (2026-11-21)

### Features

* **errors:** validate and index ledger match rules ([69ec4b3](https://github.com/dyphn1/Harness-everything/commit/69ec4b3ceae209bcab14e50f75ce4cf08d1ebdfe)), closes [#394](https://github.com/dyphn1/Harness-everything/issues/394) [#394](https://github.com/dyphn1/Harness-everything/issues/394)
* **hooks:** add the shared ledger lesson matcher ([8c87fd5](https://github.com/dyphn1/Harness-everything/commit/8c87fd56da3be9a86043168b1b031f9d0339502a)), closes [#394](https://github.com/dyphn1/Harness-everything/issues/394) [#394](https://github.com/dyphn1/Harness-everything/issues/394)
* **hooks:** carry matched ledger lessons into claude code bash context ([c844215](https://github.com/dyphn1/Harness-everything/commit/c844215506831bbad133a1dfbaa4b9c04b4c52a5)), closes [#394](https://github.com/dyphn1/Harness-everything/issues/394) [#394](https://github.com/dyphn1/Harness-everything/issues/394)
* **hooks:** carry matched ledger lessons into codex bash context ([463b1a2](https://github.com/dyphn1/Harness-everything/commit/463b1a2cf654433260824525779c0460d9d600ef)), closes [#394](https://github.com/dyphn1/Harness-everything/issues/394) [#394](https://github.com/dyphn1/Harness-everything/issues/394)
* **hooks:** carry matched ledger lessons into opencode v2 model context ([9f9118b](https://github.com/dyphn1/Harness-everything/commit/9f9118b681dbb283183f75d9d80c0c0eaa9dacff)), closes [#394](https://github.com/dyphn1/Harness-everything/issues/394) [#394](https://github.com/dyphn1/Harness-everything/issues/394)

### Bug Fixes

* **hooks:** select ledger rules from the generated index and accept git global options ([da04617](https://github.com/dyphn1/Harness-everything/commit/da046171759c505c0ea2dbfcd4b0a57d8bbe62d9)), closes [#501](https://github.com/dyphn1/Harness-everything/issues/501) [#394](https://github.com/dyphn1/Harness-everything/issues/394)

## [0.56.1](https://github.com/dyphn1/Harness-everything/compare/v0.56.0...v0.56.1) (2026-11-21)

### Bug Fixes

* **dispatch:** accept a readiness reply of ready with a period and add codex effort ([6e3bcc2](https://github.com/dyphn1/Harness-everything/commit/6e3bcc2f5ffd8256642569453a0ccf6343010fec)), closes [#497](https://github.com/dyphn1/Harness-everything/issues/497)
* **dispatch:** accept the live host label shapes in readiness and codex output ([b41a966](https://github.com/dyphn1/Harness-everything/commit/b41a96622b18e780d843a4fa3af7639bf8e47f27)), closes [#497](https://github.com/dyphn1/Harness-everything/issues/497)

## [0.56.0](https://github.com/dyphn1/Harness-everything/compare/v0.55.4...v0.56.0) (2026-11-21)

### Features

* **dispatch:** add single-run dispatch cli entry and first full path ([7268d46](https://github.com/dyphn1/Harness-everything/commit/7268d46bff18eec11736d1079bded367d1dfc288)), closes [#468](https://github.com/dyphn1/Harness-everything/issues/468)
* **dispatch:** cover single-run outcomes and document c8 ([99083cb](https://github.com/dyphn1/Harness-everything/commit/99083cb254703ce0af0135798ff2bb4e202e6c46)), closes [#468](https://github.com/dyphn1/Harness-everything/issues/468)

### Bug Fixes

* **dispatch:** classify quota from provider diagnostics and report the resolved model ([e6cf6ab](https://github.com/dyphn1/Harness-everything/commit/e6cf6abfa79d7fb8e162be6dff47cd665108555f)), closes [#468](https://github.com/dyphn1/Harness-everything/issues/468)
* **dispatch:** return not_ready when readiness diagnostics are ambiguous ([7c10235](https://github.com/dyphn1/Harness-everything/commit/7c1023594452cf3fa36b3b1e8e5ab7711cc6224a)), closes [#493](https://github.com/dyphn1/Harness-everything/issues/493) [#468](https://github.com/dyphn1/Harness-everything/issues/468)
* **dispatch:** separate provider rate limits from quota and canonicalize windows paths in tests ([3fbff51](https://github.com/dyphn1/Harness-everything/commit/3fbff51fac0d646598c94d5842c89695e12b7fbc)), closes [#493](https://github.com/dyphn1/Harness-everything/issues/493) [#468](https://github.com/dyphn1/Harness-everything/issues/468)

## [0.55.4](https://github.com/dyphn1/Harness-everything/compare/v0.55.3...v0.55.4) (2026-11-21)

### Bug Fixes

* **hooks:** finish rule-of-3 retirement across packaged hooks, tests and platform docs ([535c7ba](https://github.com/dyphn1/Harness-everything/commit/535c7ba67e327779baba84edb87fe621801b4628)), closes [#394](https://github.com/dyphn1/Harness-everything/issues/394)
* **hooks:** replace residual count-based zoom-out wording with voluntary reassessment ([62d7c11](https://github.com/dyphn1/Harness-everything/commit/62d7c119e7f75ba8e7dda57da6a095b5a6434aff)), closes [#394](https://github.com/dyphn1/Harness-everything/issues/394)
* **hooks:** retire the rule-of-3 breaker on claude code and codex ([416a6ca](https://github.com/dyphn1/Harness-everything/commit/416a6ca1586448602f3a711d130c875109140b18)), closes [#394](https://github.com/dyphn1/Harness-everything/issues/394)
* **opencode:** retire the failure-count reflection gate ([a0be9e4](https://github.com/dyphn1/Harness-everything/commit/a0be9e4647e58c62073670552accfef78a146003)), closes [#394](https://github.com/dyphn1/Harness-everything/issues/394)
* **skills:** replace count-triggered zoom-out wording in tdd and shell rules ([b28c0c2](https://github.com/dyphn1/Harness-everything/commit/b28c0c2433ba4daecad48b8c9c08d16a8f113cd1)), closes [#494](https://github.com/dyphn1/Harness-everything/issues/494) [#394](https://github.com/dyphn1/Harness-everything/issues/394)
* **skills:** trim environment-detection under the 500-token cap ([1a10829](https://github.com/dyphn1/Harness-everything/commit/1a10829401b9c74f5033c43706ab4aa416b3fc2d)), closes [#394](https://github.com/dyphn1/Harness-everything/issues/394)

## [0.55.3](https://github.com/dyphn1/Harness-everything/compare/v0.55.2...v0.55.3) (2026-11-20)

### Bug Fixes

* address four bounded Harness regressions ([fb27a44](https://github.com/dyphn1/Harness-everything/commit/fb27a4478890848038bec61d8c549ac9bc4eb4e6)), closes [#413](https://github.com/dyphn1/Harness-everything/issues/413) [#469](https://github.com/dyphn1/Harness-everything/issues/469) [#470](https://github.com/dyphn1/Harness-everything/issues/470) [#451](https://github.com/dyphn1/Harness-everything/issues/451)
* batch sparse checkout rule checks ([eb3bfa0](https://github.com/dyphn1/Harness-everything/commit/eb3bfa08f68d1514efc23528194ec958556e7361))
* distinguish in-cone sparse deletions ([ec602ab](https://github.com/dyphn1/Harness-everything/commit/ec602ab7b6c3c8eecf36c5fcb2b78341dac20718))
* encode sparse path checks with NUL delimiters ([d52d63f](https://github.com/dyphn1/Harness-everything/commit/d52d63f31991d15482a7e5877d1b5b319667fce3))

## [0.55.2](https://github.com/dyphn1/Harness-everything/compare/v0.55.1...v0.55.2) (2026-11-20)

### Bug Fixes

* align second-stage evaluation and report contracts ([#491](https://github.com/dyphn1/Harness-everything/issues/491)) ([aae6403](https://github.com/dyphn1/Harness-everything/commit/aae6403aaabd3588b2ff6e4343f07659f1d40be2))

## [0.55.1](https://github.com/dyphn1/Harness-everything/compare/v0.55.0...v0.55.1) (2026-11-20)

### Bug Fixes

* align first-stage report and verification contracts ([d6de493](https://github.com/dyphn1/Harness-everything/commit/d6de4938ddce7cd6139627ab567fbade526de6b7))

## [0.55.0](https://github.com/dyphn1/Harness-everything/compare/v0.54.1...v0.55.0) (2026-11-20)

### Features

* **errors:** add a local scanner for ledger bootstrap candidates ([b34be38](https://github.com/dyphn1/Harness-everything/commit/b34be38145348176c63f0faf26fd071115e1485f)), closes [#479](https://github.com/dyphn1/Harness-everything/issues/479)
* **errors:** add the error-ledger-bootstrap skill with routing eval ([71e64c3](https://github.com/dyphn1/Harness-everything/commit/71e64c3ba691b2c5f3c8647976c46a27a9916445)), closes [#479](https://github.com/dyphn1/Harness-everything/issues/479)
* **errors:** promote an owner-approved candidate into a target ledger ([7c8b672](https://github.com/dyphn1/Harness-everything/commit/7c8b6723f0120559805fddf9e54ea8eb8e2e8a86)), closes [#479](https://github.com/dyphn1/Harness-everything/issues/479)
* **errors:** scan repeated doc fixes and offline tracker exports ([5e36882](https://github.com/dyphn1/Harness-everything/commit/5e368829464abe8f5f66129045fe685f31ae5950)), closes [#479](https://github.com/dyphn1/Harness-everything/issues/479)
* **errors:** sync the ledger index of a target repository with --root ([0973bec](https://github.com/dyphn1/Harness-everything/commit/0973bec75a0f45b4cd4de0c9ef158c75f0186ed5)), closes [#479](https://github.com/dyphn1/Harness-everything/issues/479)

### Bug Fixes

* **errors:** close the pr 483 owner review findings ([7e35a65](https://github.com/dyphn1/Harness-everything/commit/7e35a6574bd450ebe67e866a555ad8bfd15c355d))
* **errors:** confine ledger index writes to the target ledger ([410231c](https://github.com/dyphn1/Harness-everything/commit/410231c88addb1ce8ce6666784aa05c926709d8e)), closes [#479](https://github.com/dyphn1/Harness-everything/issues/479)
* **errors:** keep private memory labels opaque in bootstrap reports ([c61f080](https://github.com/dyphn1/Harness-everything/commit/c61f08060193bb4030c21f310e197e5012b7800c)), closes [#479](https://github.com/dyphn1/Harness-everything/issues/479)
* **errors:** label the oracle unmatched share as a path-overlap proxy ([79cb92c](https://github.com/dyphn1/Harness-everything/commit/79cb92c81fae064a60c11c8bb2dc3b2868800be9)), closes [#479](https://github.com/dyphn1/Harness-everything/issues/479)

## [0.54.1](https://github.com/dyphn1/Harness-everything/compare/v0.54.0...v0.54.1) (2026-11-20)

### Bug Fixes

* **codex:** handle hook outcomes and subagent warnings ([420b36f](https://github.com/dyphn1/Harness-everything/commit/420b36f4f21e32d1ce416abbcda0c239a4ee0a8b))
* **fable:** move planning rules into execution phases and relax the prompt contract pin ([149bc78](https://github.com/dyphn1/Harness-everything/commit/149bc785ee9575c839f15a50ecb73606be0d3b0e)), closes [#476](https://github.com/dyphn1/Harness-everything/issues/476)
* **fable:** restore quoted skill description within the token budget ([7935939](https://github.com/dyphn1/Harness-everything/commit/7935939f4455ba4c885f8cfaa4b3bbb4de3a5ee5))

## [0.54.0](https://github.com/dyphn1/Harness-everything/compare/v0.53.0...v0.54.0) (2026-11-19)

### Features

* **scripts:** add a read-only write-set check for packet slices ([5953f34](https://github.com/dyphn1/Harness-everything/commit/5953f34e04cc0722f74f716ab0e53559dd1ff5ad)), closes [#402](https://github.com/dyphn1/Harness-everything/issues/402)
* **scripts:** add a report writer that owns the terminal status line ([54beeee](https://github.com/dyphn1/Harness-everything/commit/54beeee19f8eb95d90aa40b91228376493039968)), closes [#402](https://github.com/dyphn1/Harness-everything/issues/402) [#441](https://github.com/dyphn1/Harness-everything/issues/441)
* **scripts:** add new, set-status and check for the error handling map ([4f9afe2](https://github.com/dyphn1/Harness-everything/commit/4f9afe27de01ca1390a5f1b333831913f0df6a9e)), closes [#437](https://github.com/dyphn1/Harness-everything/issues/437) [#402](https://github.com/dyphn1/Harness-everything/issues/402) [#437](https://github.com/dyphn1/Harness-everything/issues/437)

### Bug Fixes

* **codex:** migrate stale tier-router prompt hooks ([d6aa9a7](https://github.com/dyphn1/Harness-everything/commit/d6aa9a711fac5007dc68ccf25732d67da8c448a5))
* **scripts:** check the write-set of the repository the command runs in ([bcf3c57](https://github.com/dyphn1/Harness-everything/commit/bcf3c577e32a4d6061298059d14caf05eaae210a)), closes [#402](https://github.com/dyphn1/Harness-everything/issues/402)
* **scripts:** let the cli status complete raw codex output without status ([b61ebea](https://github.com/dyphn1/Harness-everything/commit/b61ebea855fc265feaa0f63715f9500e1ee96f4b)), closes [#402](https://github.com/dyphn1/Harness-everything/issues/402)

## [0.53.0](https://github.com/dyphn1/Harness-everything/compare/v0.52.0...v0.53.0) (2026-11-18)

### Features

* **observations:** inject the label contract and record opencode turns ([2fa9d6d](https://github.com/dyphn1/Harness-everything/commit/2fa9d6d4c516c858c763a9a6a5110edf778f5019))
* **system-one:** import live observations into the cycle store ([aa8af52](https://github.com/dyphn1/Harness-everything/commit/aa8af5256efef61807f6b7927b43927f0b4abaf5))
* **system-one:** report per-host label acceptance before filtering ([63c817b](https://github.com/dyphn1/Harness-everything/commit/63c817b5e9c8481df1da7206e37673f45275ef8e))

### Bug Fixes

* **opencode:** bind each prompt to its session workspace ([861e55e](https://github.com/dyphn1/Harness-everything/commit/861e55ec1627a41b31c6139c6e7ba7b53ef3bb7d))
* **opencode:** close the observation turn on v2 execution events ([9051c28](https://github.com/dyphn1/Harness-everything/commit/9051c28e2818aa6826e483e0edb4e458c94a4871))
* **opencode:** read the final reply from the v2 session context ([fb24958](https://github.com/dyphn1/Harness-everything/commit/fb2495817e27f596aa4001ff3a99f97c7d021588))
* **opencode:** run the router with node inside the bun host ([f7addfc](https://github.com/dyphn1/Harness-everything/commit/f7addfc0290af7622a1e30560b1ea746bb77cd10))
* **opencode:** settle disposal while completion context is pending ([554b812](https://github.com/dyphn1/Harness-everything/commit/554b81232854b67e3abf4d85a217d8e0277753c3)), closes [#448](https://github.com/dyphn1/Harness-everything/issues/448)
* **opencode:** stop publishing state after plugin disposal ([a0f8204](https://github.com/dyphn1/Harness-everything/commit/a0f8204a9a70834c990284c9ba5f49652553ec6d)), closes [#448](https://github.com/dyphn1/Harness-everything/issues/448)
* **opencode:** translate v2 lifecycle events and guard stale bindings ([5371ead](https://github.com/dyphn1/Harness-everything/commit/5371ead206de2622dcb7616380be48855cf3e493))
* **system-one:** keep cross-month cycle history for trend decisions ([e918e45](https://github.com/dyphn1/Harness-everything/commit/e918e455c47ad53940d8f6c22cb37e9ec0d28d20)), closes [#443](https://github.com/dyphn1/Harness-everything/issues/443) [#446](https://github.com/dyphn1/Harness-everything/issues/446)
* **system-one:** reject incompatible history on cycle resume ([e6af72f](https://github.com/dyphn1/Harness-everything/commit/e6af72f87cfb552d6683fde9683677f41ae2e892)), closes [#446](https://github.com/dyphn1/Harness-everything/issues/446)

## [0.52.0](https://github.com/dyphn1/Harness-everything/compare/v0.51.0...v0.52.0) (2026-11-15)

### Features

* **observations:** drop the context-dependent label field ([a722bae](https://github.com/dyphn1/Harness-everything/commit/a722bae340431b2e8fe488de00f30ccc535e3190))
* **observations:** record the system one version and suggestion per turn ([56e27c0](https://github.com/dyphn1/Harness-everything/commit/56e27c0872cc429e8464612909c23895e366ec9d))
* **system-one:** add the owner-started training cycle kit and runbook ([4ebde21](https://github.com/dyphn1/Harness-everything/commit/4ebde21b43316d5634f36ff8deeb335a9c00cbac))
* **system-one:** install, activate and roll back private weight versions ([207b3dd](https://github.com/dyphn1/Harness-everything/commit/207b3ddeb673096d6a32f5d9bcbf49b32e2666a4))
* **system-one:** judge versions by long-term calibration and coverage curves ([a647de9](https://github.com/dyphn1/Harness-everything/commit/a647de9334fe583f1652fa0f92de02b7aee5121f))
* **system-one:** read hand-off file headers as system one input ([444a889](https://github.com/dyphn1/Harness-everything/commit/444a889cde392974c6b23d02841c977931823513))
* **system-one:** read per-option sigmoid scores and record gates as baseline ([a32ae49](https://github.com/dyphn1/Harness-everything/commit/a32ae49b1cb3125803292283d6b31541d183c3e1))
* **system-one:** run validity, intent and tier live with explicit precedence ([8d2e66e](https://github.com/dyphn1/Harness-everything/commit/8d2e66ef83c3b7d3a69aede41d98c2ac4f822268))
* **system-one:** train validity, intent and tier with per-option sigmoid ([3e14598](https://github.com/dyphn1/Harness-everything/commit/3e14598efb345d13054f2ec87cfde29244180615)), closes [#264](https://github.com/dyphn1/Harness-everything/issues/264)
* **workflow:** generate hand-off files with a short yaml header ([3a1c779](https://github.com/dyphn1/Harness-everything/commit/3a1c7797873173964bbfe3d4ea0705154d110d84))

### Bug Fixes

* **system-one:** count correct actionable validity decisions in curves ([0c9c127](https://github.com/dyphn1/Harness-everything/commit/0c9c127bb285721fb8e3391c5edaadb7a2d24747))
* **system-one:** count option tokens in the training batch budget ([dde4e07](https://github.com/dyphn1/Harness-everything/commit/dde4e0735eefd32cd17594d29d24199d86cc7517))
* **system-one:** keep legacy score contracts beside per-option sigmoid scores ([8a5522d](https://github.com/dyphn1/Harness-everything/commit/8a5522d4407fc5726b42c6d2bbe10f8c22341059))
* **system-one:** let live score the trained intent catalog ([61d17f8](https://github.com/dyphn1/Harness-everything/commit/61d17f8fc42725cf4c195638b622f7c81567bd0a))
* **system-one:** make the trained catalog the single source of stage options ([1c0d8fc](https://github.com/dyphn1/Harness-everything/commit/1c0d8fcf7179192d02e6fceddc98da22a11ee17f)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)
* **system-one:** package infeasible thresholds as reference-only options ([ce94f57](https://github.com/dyphn1/Harness-everything/commit/ce94f57c5f9cf6f038be7b30e662d95a7eb5c2d6))
* **system-one:** resolve the private data destination before writing prompts ([13b97c8](https://github.com/dyphn1/Harness-everything/commit/13b97c881083ca03a1676155a07d43b2b18866e7)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)
* **system-one:** restore the 16384 default training batch budget ([ff1cd93](https://github.com/dyphn1/Harness-everything/commit/ff1cd93f14bf6d6bd154e19bfeed7bab4850bc46))
* **system-one:** score holdouts with the trained option catalog ([8f44f59](https://github.com/dyphn1/Harness-everything/commit/8f44f59dcfe2504c2375dabfd2b8cd16d5e970be))
* **system-one:** score legacy categorical checkpoints with softmax again ([7cfb1bb](https://github.com/dyphn1/Harness-everything/commit/7cfb1bb91bbc4efb3d33c7936f96aac448994048))
* **system-one:** send intent disagreements to the judge vote ([c5a2747](https://github.com/dyphn1/Harness-everything/commit/c5a2747deab92f3156011ce360950412561b55e5)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)
* **system-one:** share one version manifest contract across kit and runtime ([55e96b6](https://github.com/dyphn1/Harness-everything/commit/55e96b6e9c590ba677f5ff6e938649a4b95c852b))

## [0.51.0](https://github.com/dyphn1/Harness-everything/compare/v0.50.0...v0.51.0) (2026-11-11)

### Features

* **doc-reconciliation:** accept bounded e1 workflow-state writers (w6) ([7efe5f5](https://github.com/dyphn1/Harness-everything/commit/7efe5f597122141622de1d707ebe6bee3a0a54ef)), closes [#341](https://github.com/dyphn1/Harness-everything/issues/341)

### Bug Fixes

* **doc-reconciliation:** apply the failure veto to workflow review steps ([c6dab12](https://github.com/dyphn1/Harness-everything/commit/c6dab1269dfdc143da95edd7a52ab832d8d8e6a4)), closes [#341](https://github.com/dyphn1/Harness-everything/issues/341)
* **doc-reconciliation:** let a matching failure veto final-review completion ([2fbcaa4](https://github.com/dyphn1/Harness-everything/commit/2fbcaa4fdb422da84d97c0b037a91a4fe1a5168d)), closes [#341](https://github.com/dyphn1/Harness-everything/issues/341)
* **doc-reconciliation:** order final review after the correlated worker closes ([4aa016c](https://github.com/dyphn1/Harness-everything/commit/4aa016ccf11f7db129b9969d7594f9eb2bdb3c08)), closes [#341](https://github.com/dyphn1/Harness-everything/issues/341)

## [Unreleased]

* **hooks:** a Bash call on Claude Code waits less for the hooks before and after it; what they say and decide is the same
* **workflow:** a `perf-change` step for making a hot path faster: a limit for each part, no caches or limits in place of a fix, and only changes that `perf-compare.js` measures as a gain

* **hints:** `verify-install`, `doctor` and `update` print commands that work without `harness` on the PATH
* **update:** `--dry-run` says that nothing was changed, and why a host of the same version is updated
* **dispatch:** `lint` names the files or the check that a card leaves out
* **board:** `add` says when `accept` is a sentence and not a command

* **windows:** hooks, and the predictor server from the environment that Harness installs, start without a console window; a server that cannot be started is reported at once
* **hooks:** calls at the same time no longer show the environment header twice

* **verify-install:** finds the plugins of Claude Code, Codex, Antigravity and OpenCode, and names the update command for one that is old or damaged
* **install:** says in plain words when the CLI of a host is missing; JSON only with `--json`
* **opencode:** an interrupted first installation is finished by the next `harness update`
* **opencode:** a worker without access outside its folder can record its workflow plan with the tool `harness_workflow`; `opencode-plugin/README.md` has the permission entry
* **board:** the commands that an agent is told to run work without `harness` on the PATH
* **experience:** text that only quotes an error no longer switches a lesson off, only a single command that the lesson is about does; `harness doctor` lists the lessons that are off
* **telemetry:** work of a Codex started from Claude Code counts as Codex
* **update:** `harness update` and `harness install` end with success when only a finding of `harness doctor` is left that has nothing to do with the update, such as an old variable name; the finding is still shown
* **docs check:** no longer hangs on macOS with a large file

* **predictor:** launch the detached server through Python `Popen` on Windows so it does not hold the hook's pipes open

* **Before uninstalling 1.28.0 or earlier**, back up `.harness/` and update Harness first. Older uninstallers delete that folder, including project lessons and verification settings.
* **When updating Claude Code**, check `harness doctor` for hook paths under `_npx`. For project hooks, run `npm install -g harness-everything` and then `harness install --claude` in the project. For the plugin, run `harness plugin-sync --host claude` and remove the obsolete project hook entries. Keep your own hooks.
* **hooks:** a visit to a folder outside a repository, or several calls at the same time, no longer repeat the environment header

* **after the update:** Codex: the hooks changed. Open `/hooks` and trust them again, one copy only. Reminders now reach the agent.
* **after the update:** Claude Code: start a new session.
* **after the update:** A project with `harness install`: run it again, then `harness verify-install`. A file of yours with the name of one of ours in `harness-everything/references/` is kept as `*.replaced`.
* **after the update:** `harness add` no longer accepts the name of a host, which it ignored before: use `harness install --claude --skill <name>`.
* **action gate:** adding a file that usually holds secrets to git only gives a reminder now, because it can be undone. A push that would send such a file for the first time is asked instead, also when a later commit deletes the file
* **memory:** after a rule is written, the active rules on the same subject are shown, so that two rules do not contradict each other
* **submodules:** the header now says to record the new commit of a submodule in the superproject when the work is complete, not after every commit
* **submodules:** in a superproject, its rules in `.harness/experiences` now also reach its submodules. The start-of-work header names the submodule and its superproject, says that `git status` outside does not list files changed inside, and is shown once for each part instead of at every move between them
* **verification reminder:** `go vet`, `go build`, `cargo clippy`, `cargo build` and `cargo nextest run` count as checks
* **change size reminder:** in a large repository the hook no longer scans the whole tree before every tool call. After a scan of 0.1 s or more it waits 20 times as long, at most a minute; in the VS Code source a call went from 0.58 s to 0.03 s
* **codex:** the action gate also stops calls when Codex was started from Claude Code; before, it took the host for Claude Code and let them run. It also stops a call when its input is broken or does not arrive
* **action gate:** it notices a secrets file that is sent away, a downloaded script that is run and a repository that is made public. On Claude Code such a high-risk action asks the first time, also in auto mode, and after an approved run only shows a message; Codex and Antigravity stop the call ([#745](https://github.com/dyphn1/Harness-everything/issues/745))
* **action gate:** it reads past `env`, `sudo`, `bash -c` and `xargs`, knows more irreversible commands, and no longer stops branch names, quoted text, file contents or dry runs ([#745](https://github.com/dyphn1/Harness-everything/issues/745))
* **action gate:** structured changes that can be undone, such as creating a draft or closing an issue, are left to the host on every platform; merges, overwrites, changes of access and making a repository public are still gated ([#745](https://github.com/dyphn1/Harness-everything/issues/745))
* **action gate:** a git command with about 30 `-c` options no longer keeps the hook busy for minutes
* **board:** a session start records the commit it began from, so that finished work can be repeated for a comparison
* **board:** on Codex a card names the command that closes it, because Codex hides exit codes from hooks
* **router:** a word that only names a subject, such as architecture or verifier, no longer sends a small request to the team workflow ([#673](https://github.com/dyphn1/Harness-everything/issues/673))
* **action gate:** a tool call can no longer pass by calling its own action harmless; `docs/hooks-safety/gate-rules.md` checks every rule with examples
* **status:** the prompt hook says when to leave the Harness Status block out, and prints the template only for a new tier 2 or tier 3 request ([#672](https://github.com/dyphn1/Harness-everything/issues/672))
* **release:** CI fails when a pull request changes a skill or a hook but nothing in it triggers a release
* **board:** a card that names a renamed Harness skill shows its current name
* **board:** a card closes when the session itself runs its accept command: the Claude Code and Codex hooks record an exact run with a reported exit code and answer with the `Next:` line
* **docs:** CI fails when a document under `docs/<topic>/` cannot be reached by links from the page of its topic (`npm run test:docs:reachable`, also run by `test:references`)
* **board:** a card can name one skill with a first action, and one `Next:` line from fixed rules shows it at a session start, when a card closes and in `harness board next`
* **hooks:** the Claude Code and Codex hooks deliver the current board card and the lessons stored for the machine and the repository; `harness doctor` warns when stored lessons have no reader ([#732](https://github.com/dyphn1/Harness-everything/issues/732))
* **board:** a card can close with a written confirmation when no command can test it (`harness board confirm`), and `harness board count` counts completed phases by month with the two kinds apart
* **distribution:** stage a standalone Codex/Antigravity host plugin from canonical sources in CI and mark generated package paths for focused review and search (#706). Staging, plugin sync and the package parity check fail closed on symlinks and other non-regular entries, naming the path. Fresh-install and upgrade parity between the tracked and generated package is checked through each consumer (Codex marketplace identity, Codex compatibility hooks, Antigravity sync, npm tarball, public Skills submission), and those installers refuse an incomplete package. The Codex marketplace now installs the generated package from the `host-plugin` branch, which the release job publishes from each release tag; Antigravity sync stages a fresh package from a checkout; the repository no longer tracks the 339 generated package files (run `npm run plugin:sync` after cloning), with CI guarding the tracked boundary, `.npmignore` and release assets.
* **multi-agent roles:** `docs/multi-agent-roles.md` and an AGENTS.md summary set the standing coordinator / advisor / tester / worker / reviewer / monitor rules; full suites are coordinator-only. The six dispatch experiences (monitor cron, closed stdin, agy permissions and relative paths, OpenCode standalone, no dangerous skip) move from test-only machine seeds to the repo store, plus `worker-no-full-suite`, so they ship with the repository. Roles (`docs/roles/`) and path rules (`docs/path-rules/`) render into Claude Code, Codex, Antigravity and OpenCode project files via `npm run host-rules:sync`; `test:consistency` fails on drift. Host-only facts and known issues are kept per host in `docs/hosts/`.
* **v2 header:** with an active board card, the environment header names the card's accept command instead of the repo test suite (replay round 2: the suite name sent a light model into 10-minute full runs).
* **error-ledger:** memory-site extraction rejects URL, absolute, drive and traversal context inside mixed wrapper + Markdown-link tokens through one shared helper (#545); the process-view site classifier treats version strings and prose clauses as non-paths while keeping spaced paths and trailing annotations, through one shared module (#541).
* **v2 hooks (live noise):** the Stop test reminder ignores git-ignored and outside-repo edits and fires once per tree state; the environment header is re-sent when the session's repo or worktree changes, not on every cwd change; failure classification reads only the tool's output, so a no-match `grep`/`rg`/`test`/`diff` exit 1 is not a failure while other silent non-zero exits still are.
* **v2 board:** the work board (cards, overview, accept witness) now lives under the Harness home (`~/.harness/boards/<repo-key>/`, shared by linked worktrees) instead of `<repo>/.harness/board/`; work division is session data, while roadmaps and tickets stay in the repo. `HARNESS_BOARD` still overrides.
* **v2 (#688, Slice 1, opt-in; v1 unchanged):** `v2/` adds `harness sense` (environment fingerprint), addressed experiences (machine `~/.harness/experiences/` + repo `.harness/experiences/`, `exp list|approve|reject`), a Claude Code hook adapter (`v2/hooks/claude-code.settings.json`) that delivers ≤3 matching experiences through `additionalContext` and reports one missing-test gap at Stop, `harness verify -- <cmd>` for hosts without hooks, a tool-written observation log, and a ≤15-line entry template.
* **tdd:** select proof from the acceptance contract: `tdd` stays required for behaviour changes, an unnecessary full scored report is marked N/A with a reason, a focused RED→GREEN flip suffices only when it covers the whole condition, and finite or provable conditions are verified in full; adds four short templates (simple fix, security boundary, integration, docs-only) (#663).
* **opencode:** the plugin resolves its runtime from one validated source or flat artifact beside the entry (shared `classifyArtifactRoot`, no cwd or ancestor fallback, escaping links rejected once at load), the README global and project recipes are repaired and replayed verbatim in tests, and an unavailable runtime is surfaced once per session instead of only in the server log (#662).
* **workflow:** every `workflow-disposition` subcommand accepts `--help`/`-h` with its required flags (including disposition-dependent ones) and a valid example, without touching session state; the first-turn router context shows step and obligation closeout hints, omitted for Fable plans (#664).
* **tdd:** name the installed-skill quality-gate command (`node "<this-skill-dir>/scripts/quality-gate.js"`) and link the quality model, fixture and schemas; the repo npm alias stays a checkout convenience, and the gate is described as a semantic requirement, not an automatic hook (#663).
* **agy:** honor documented Stop continuation guards and forced-invocation limits (#642).

### Self-Evolve Memory

* **self-evolve:** add governed, audited memory retirement and supersession while keeping candidate observations evidence-only.

### CLI & Public Readiness (#591)

* **cli:** add `--version`, `-v`, and `version` command output from `package.json` and align `--help` usage with registry-first `npx harness-everything` / `harness` commands.
* **docs & community:** align `README.md`, `package.json`, policy docs (`SECURITY.md`, `PRIVACY.md`, `SUPPORT.md`, `TERMS.md`), `docs/README.md`, `ROADMAP.md`, and `.github/` templates with unified Harness Everything identity and evidence boundaries.

### System One external layer (ECHL arm H)

* **system-one:** a version may now carry a per-stage `<stage>.layer.json` (temperature, per-option bias and a char-gram kNN blend over the train split) recorded in the manifest as `layer` + `layerSha256`. Install, activation, the provider and the resident verify it like the weights and include it in the active identity; versions without a layer score exactly as before. The cycle fits the layer on the trainer's validation split with two-fold out-of-fold selection, calibrates thresholds on the out-of-fold scores, and packages it (`scripts/system-one-fit-layer.py`). Training data and the kNN index stay private (#567).

### System One training on Colab

* **system-one:** `scripts/system-one-train.py` accepts `--device cpu|cuda|auto` (default `cpu`, CPU outputs unchanged) and records `device` and `torch` in the checkpoint metadata and `train-report.json`. The new `scripts/system-one-colab.js` runs the cycle `train` stage on a Google Colab VM through `google-colab-cli`: it uploads only the built `training/v1*` files plus the public trainer and catalog fixtures under a sha256 manifest, accepts each stage only from a downloaded `remote-status.json` with per-file hashes, always stops the VM, and leaves a run dir that the unchanged local `evaluate` → `package` path accepts (#563).

### E1 pilot retirement

* **e1:** the E1 doc-reconciliation pilot is retired (#553). Its runtime modules and the W6 `inventory`/`seal` CLI (`hooks/scripts/w6-state-operations.js`) have been removed, and every `HARNESS_DOC_RECONCILIATION_PILOT` value is now ignored. Finish in-flight E1 work on the previous release, or end it and open a new session to redo review and verification. Recorded evidence stays in place; `doc-check` and document governance are unchanged.

### BREAKING CHANGES

* **opencode:** support OpenCode V2 plugin API only; OpenCode 1.x / V1 is unsupported (#453). Removed the public `HarnessEnforcement` named V1 factory export, host `session.idle`, and legacy session-id event fallbacks; the V2 default export (`{ id, setup(ctx) }`) is now the only public surface. Historical OpenCode 1.18.31 evidence is retained for provenance only and does not establish V2 support.

- Codex defers exact Issue comments and completed closes to native host permissions (#508).

- OpenCode V2: accept the live `shell` tool name alongside `bash` for ledger lesson injection and turn observations, with live-shape mechanism rows (#509).

- Error-ledger lesson injection (#394): ledger records gain optional `match` rules; a shared matcher carries matched Cue/Lesson text into Claude Code, Codex and OpenCode V2 context at a `git commit` action and its commitlint failure (mechanism evidence; OpenCode V1 delivery unchecked). ROUTE-001 is superseded.

- Retired the Rule-of-3 failure-count breaker on Claude Code, Codex and OpenCode (#394). Hooks no longer count same-signature failures, block tools, demand a reflection report or offer `harness:reset`; legacy breaker state is ignored. Zoom-out is agent-initiated: an agent may reassess on a first meaningful failure and may keep iterating while attempts produce new evidence. Error-ledger lesson injection remains planned under #394.

### Features

* **system-one:** Opt-in machines can run System One live (`HARNESS_SYSTEM_ONE_MODE=live`): CUA-S1 validity → intent → tier with independent per-option sigmoid scores shown as reference confidence, explicit choices and the structural floor ahead of it, the lexical tier as fallback. Weights are private versions installed, activated and rolled back with `install.js`; nothing is enabled by default.
* **system-one:** Owner-started training cycle (`scripts/system-one-cycle.js`, runbook `docs/system-one-cycle.md`): collect, label, judge, build, train under a CPU/memory guard, evaluate by long-term calibration and coverage curves, package and publish. Hand-off files can carry a short YAML header (`scripts/handoff-file.js`) that System One reads as input.
* **observations:** The turn label line drops `contextDependent`; `invalid` now means only that the prompt needs conversation context, and agent-written prompts are ordinary prompts. Turn records keep the System One version and suggestion.
* **CI:** Skip the three-platform Node 24 self-regression matrix for pull requests limited to approved documentation, benchmark results, error ledger, or changelog paths.
* **doc-reconciliation:** credit only correlated, bounded workflow-state operations for the approved row-17 outline cycle

### Bug Fixes

* **codex:** report stale npx tier-router prompt hooks and let users migrate them to the JSON adapter (#457).

## [0.50.0](https://github.com/dyphn1/Harness-everything/compare/v0.49.0...v0.50.0) (2026-11-09)

### Features

* **governance:** split the guard workflow and protect only authoritative doc membership ([5a46e67](https://github.com/dyphn1/Harness-everything/commit/5a46e673525a28f9df770b8eefe2dce4bf7ae9e8))

### Bug Fixes

* **governance:** keep the extracted guard job in the release gate ([24c3b10](https://github.com/dyphn1/Harness-everything/commit/24c3b10a6530dd33fff22788a2219bd36ceb1447))

## [0.49.0](https://github.com/dyphn1/Harness-everything/compare/v0.48.0...v0.49.0) (2026-11-08)

### Features

* **doc-reconciliation:** attribute outline writers by phase under the approved e1 contract ([fe1a3e0](https://github.com/dyphn1/Harness-everything/commit/fe1a3e0bc2f73ab7789615d116ea27696d55860f)), closes [#341](https://github.com/dyphn1/Harness-everything/issues/341) [#341](https://github.com/dyphn1/Harness-everything/issues/341)
* **doc-reconciliation:** honor an owner-approved dependency-artifact inventory scope ([9c08c8a](https://github.com/dyphn1/Harness-everything/commit/9c08c8aa16cf876522afd554320e9b39e7db3bcb))

* **doc-reconciliation:** replace the blanket outline writer rule with a phase-aware policy: a coordinator write or git add/commit of the pinned target before review earns credit, and every other captured writer stays ambiguous (#341)

### Bug Fixes

* **doc-reconciliation:** bind b-to-o git add to pinned targets and allow only simple commits ([20128c3](https://github.com/dyphn1/Harness-everything/commit/20128c353e545ca3070b70048678e6a4b02df36f))
* **doc-reconciliation:** bind the outline review to the git identity recorded at reviewer start ([85ecc8a](https://github.com/dyphn1/Harness-everything/commit/85ecc8abf272f921c3513d666c34cc75b602a43c)), closes [#341](https://github.com/dyphn1/Harness-everything/issues/341) [#341](https://github.com/dyphn1/Harness-everything/issues/341)
* **doc-reconciliation:** credit outline writers only for exact pinned-target spellings ([22dc944](https://github.com/dyphn1/Harness-everything/commit/22dc944ace6efc098ecf8b865ad0b82168b2f3fa))
* **doc-reconciliation:** fail closed on unsupported selector globs and self-contain husky fixture ([3732b13](https://github.com/dyphn1/Harness-everything/commit/3732b1346c97b7229426a587338c800f5a5e5968)), closes [#325](https://github.com/dyphn1/Harness-everything/issues/325) [#341](https://github.com/dyphn1/Harness-everything/issues/341) [#396](https://github.com/dyphn1/Harness-everything/issues/396)
* **doc-reconciliation:** keep task-pin identity out of the dependency-root overlap guard ([4962c5e](https://github.com/dyphn1/Harness-everything/commit/4962c5ed13942af00d9792e760ea88bbbb06370e))
* **doc-reconciliation:** require a unique outline reviewer lifecycle and per-commit outline scope ([06ee12d](https://github.com/dyphn1/Harness-everything/commit/06ee12dd0e22e077cdaed39de45681706339b09a)), closes [#341](https://github.com/dyphn1/Harness-everything/issues/341)
* **doc-reconciliation:** require regular in-root outline targets and regular-file o tree entries ([782e19f](https://github.com/dyphn1/Harness-everything/commit/782e19f7ee448090cfde6d328210a01be02ddb40))
* **doc-reconciliation:** resolve absolute selectors against the workspace root ([0a1c8b1](https://github.com/dyphn1/Harness-everything/commit/0a1c8b130c6c9c6d66383c69218c20133dd30f10))
* **doc-reconciliation:** treat brace, bracket and dot-dot selectors as overlapping ([59037db](https://github.com/dyphn1/Harness-everything/commit/59037db846ca3b3a93f8bbf8c373b03b275015dd)), closes [#341](https://github.com/dyphn1/Harness-everything/issues/341) [#396](https://github.com/dyphn1/Harness-everything/issues/396)

* **doc-reconciliation:** keep outline approvals durable and detect dependency-root selector overlaps conservatively, including unsupported glob syntax and parent traversal

## [0.48.0](https://github.com/dyphn1/Harness-everything/compare/v0.47.5...v0.48.0) (2026-11-07)

### Features

* **doc-reconciliation:** owner-approved dependency-artifact inventory scope ([#396](https://github.com/dyphn1/Harness-everything/issues/396)) ([f571ec6](https://github.com/dyphn1/Harness-everything/commit/f571ec68519a6af46a7bef6230cbb639152ff950)), closes [#325](https://github.com/dyphn1/Harness-everything/issues/325) [#341](https://github.com/dyphn1/Harness-everything/issues/341)

* **doc-reconciliation:** support a baseline-pinned, opt-in inventory exclusion for untracked artifacts under `node_modules` and `.husky/_`, with overlap guards that resolve absolute selectors against the workspace while ignoring task-pin identity metadata.

## [0.47.5](https://github.com/dyphn1/Harness-everything/compare/v0.47.4...v0.47.5) (2026-11-03)

### Bug Fixes

* **behavioral-evals:** detect npm ERR! lines in quality gate output ([b599224](https://github.com/dyphn1/Harness-everything/commit/b599224ba09f27dc1f5e5c1156c40c20e57f6f52))
* **behavioral-evals:** grade tdd quality gate on independently re-evaluated evidence ([f9433ed](https://github.com/dyphn1/Harness-everything/commit/f9433ed535ba4b1882029622a31325ae564cdd50)), closes [#311](https://github.com/dyphn1/Harness-everything/issues/311)
* **behavioral-evals:** grade the last quality gate attempt, not the last completed run ([8065345](https://github.com/dyphn1/Harness-everything/commit/806534592dbc47665868e74a36b4095d44a2647b))
* **behavioral-evals:** order gate workspace checks before outcome and compare printed report ([ded48fd](https://github.com/dyphn1/Harness-everything/commit/ded48fd7221cb66c61cc58a70c1f4924f0c0fc82))
* **behavioral-evals:** require observed gate success and full retained report ([47d35d7](https://github.com/dyphn1/Harness-everything/commit/47d35d725623a4355dcc8a054347ec68832edaa2))
* **tdd:** keep source defect evidence reviewer-required ([443e966](https://github.com/dyphn1/Harness-everything/commit/443e96635c972713acd9fa76e974cb79bfa310ff))
* **tdd:** read assert.* expected from second argument; tolerate trailing semicolon ([1745ea2](https://github.com/dyphn1/Harness-everything/commit/1745ea2860a2566703af93ec23fc1ff1b00d7eef))
* **tdd:** require quoted assertion evidence for source conflict claims ([e9e1ab9](https://github.com/dyphn1/Harness-everything/commit/e9e1ab9b8170054a1ecf57b440b18124b4f99108)), closes [#312](https://github.com/dyphn1/Harness-everything/issues/312)
* **tdd:** require same-subject assertions for SOURCE_CONFLICT evidence ([d0ab25f](https://github.com/dyphn1/Harness-everything/commit/d0ab25fb810f390921acc9f38584eead95f18214))
* **tdd:** verify sourceEvidence expected values against quoted literals ([77a8ba6](https://github.com/dyphn1/Harness-everything/commit/77a8ba690de69db9852371270e86c063d30b77ed))

* **code-review:** add evidence-gate counterexamples (claimed vs observed, select then judge, one witness per rule, comparable subjects and honest labels) for reviewers and author self-review.

* **zoom-out:** the author applying review fixes counts repair-loop rounds too; a decision class repeated from the previous round triggers Phase 2 before editing.

## [0.47.4](https://github.com/dyphn1/Harness-everything/compare/v0.47.3...v0.47.4) (2026-11-03)

### Bug Fixes

* **behavioral-evals:** grade the whole final assistant message for json-only ([ebbe33c](https://github.com/dyphn1/Harness-everything/commit/ebbe33c7ac8beb3d2b104f81666f06a0ebfcd77d)), closes [#308](https://github.com/dyphn1/Harness-everything/issues/308)
* **behavioral-evals:** recombine final text parts exactly for json-only grading ([de8341c](https://github.com/dyphn1/Harness-everything/commit/de8341c0621c6aacf319467a9e3c9b1420f51f37)), closes [#308](https://github.com/dyphn1/Harness-everything/issues/308)

## [0.47.3](https://github.com/dyphn1/Harness-everything/compare/v0.47.2...v0.47.3) (2026-10-31)

### Bug Fixes

* **docs:** preserve exact file identities in derived comparisons ([8bc3ddb](https://github.com/dyphn1/Harness-everything/commit/8bc3ddbac38eaffa7495e70922dc1240f9aa63eb))
* **docs:** repin shipped verifier after exact file identity fix ([c24d0f1](https://github.com/dyphn1/Harness-everything/commit/c24d0f100ce392edd02275aa06b58f141ade6cdd))
* **opencode:** invalidate idle waiters on session reset ([41b2663](https://github.com/dyphn1/Harness-everything/commit/41b2663f66edbe77188c3ca9fa3b0add6f7ab76d))
* **opencode:** stream verification asynchronously within a shared budget ([1470247](https://github.com/dyphn1/Harness-everything/commit/1470247249548ec6ccf2acaf97463824e0268be4)), closes [#338](https://github.com/dyphn1/Harness-everything/issues/338)

## [0.47.2](https://github.com/dyphn1/Harness-everything/compare/v0.47.1...v0.47.2) (2026-10-31)

### Bug Fixes

* **benchmarks:** close offline pilot evidence review gaps ([fa3bee6](https://github.com/dyphn1/Harness-everything/commit/fa3bee6b948265a7203a1414a1a05dab9d6d6a58))
* **benchmarks:** detect explicit TDD quality gate invocations ([53c0181](https://github.com/dyphn1/Harness-everything/commit/53c018112c01ebb5b270aeb14fdce5528e195e1a)), closes [#318](https://github.com/dyphn1/Harness-everything/issues/318)
* **benchmarks:** make offline attribution independent of filesystem order ([998ff4b](https://github.com/dyphn1/Harness-everything/commit/998ff4b2ad31c0e7abef1dda7c74db53faec76c8))
* **benchmarks:** restore pinned ESM replay fixture ([664da1e](https://github.com/dyphn1/Harness-everything/commit/664da1e4f32251bd9e4c79d78fef5152cd9b86cd))

## [0.47.1](https://github.com/dyphn1/Harness-everything/compare/v0.47.0...v0.47.1) (2026-10-31)

### Bug Fixes

* **doc-reconciliation:** match line terminators in derive-mirror ** globs ([900ec05](https://github.com/dyphn1/Harness-everything/commit/900ec054d408616ff7f7b61dc550586164a809c8)), closes [#383](https://github.com/dyphn1/Harness-everything/issues/383)
* **docs:** match line terminators in recursive document globs ([7c6259d](https://github.com/dyphn1/Harness-everything/commit/7c6259d7070c429d00326076d42e53bb14b092dd)), closes [#383](https://github.com/dyphn1/Harness-everything/issues/383)
* **self-evolve:** bind helper lookup to one validated installation ([e28d478](https://github.com/dyphn1/Harness-everything/commit/e28d478bd7304e5e12842962e42bda445776a21d))
* **self-evolve:** resolve workspace helpers across source and packaged layouts ([57d1017](https://github.com/dyphn1/Harness-everything/commit/57d101735bdab7dea9da71a1c5e71d6beae4eae6)), closes [#379](https://github.com/dyphn1/Harness-everything/issues/379)

## [0.47.0](https://github.com/dyphn1/Harness-everything/compare/v0.46.3...v0.47.0) (2026-10-29)

### Features

* **doc-reconciliation:** qualify claude outline dispatch from flat run8 capture ([dc524e5](https://github.com/dyphn1/Harness-everything/commit/dc524e50596429e9b9d504e11fb5584a5b75805c))

* **doc-reconciliation:** qualify the retained Claude Code 2.1.312 run8 outline mapping only; OpenCode, Codex, other Claude versions and E1 remain unqualified.

### Bug Fixes

* **doc-reconciliation:** give derived-regenerate a registered production producer ([a070b65](https://github.com/dyphn1/Harness-everything/commit/a070b6562f6d0c3931d014abfdb3a6f23aa3cfc9))
* **doc-reconciliation:** let a post-draft reviewer start outside the draft interval ([ae60b04](https://github.com/dyphn1/Harness-everything/commit/ae60b045da6313b17a151ece0be3c424a48477d4))
* **doc-reconciliation:** map pinned evid rows and select only verdict reviews ([ecf907d](https://github.com/dyphn1/Harness-everything/commit/ecf907d46827aaff3f4fc645f9a7b1547e26b146))
* **doc-reconciliation:** sanitize outline dispatch tokens and test the derived seam end to end ([c30b20b](https://github.com/dyphn1/Harness-everything/commit/c30b20ba6d5899805a6f6e6468fe68b04a71ef31))

* **doc-reconciliation:** pin the owner-approved VERI-to-EVID row mapping and exclude ordinary SubagentStop completions from quality-review candidates.

* **doc-reconciliation:** allow uniquely identified same-root reviewers that start after the correlated draft worker stops.

- **doc-reconciliation:** add registered derived-view checks that bind in-memory lifecycle-index generation to the unchanged source corpus, config and target bytes.

## [0.46.3](https://github.com/dyphn1/Harness-everything/compare/v0.46.2...v0.46.3) (2026-10-28)

### Bug Fixes

* **doc-reconciliation:** clear outline reviewers that stopped before dispatch ([d62bdb8](https://github.com/dyphn1/Harness-everything/commit/d62bdb870523e39a19f63a117557794c21387e3c))
* **doc-reconciliation:** require a unique reviewer start before clearing it ([99527f6](https://github.com/dyphn1/Harness-everything/commit/99527f6df6729ae8a5db331fc39bed5359797f17))

## [0.46.2](https://github.com/dyphn1/Harness-everything/compare/v0.46.1...v0.46.2) (2026-10-28)

### Bug Fixes

* **doc-reconciliation:** pin the outline task binding at plan/start ([5823c48](https://github.com/dyphn1/Harness-everything/commit/5823c4881ccd6647c1af58e8d295f878e4f1020e))

## [0.46.1](https://github.com/dyphn1/Harness-everything/compare/v0.46.0...v0.46.1) (2026-10-28)

### Bug Fixes

* **doc-reconciliation:** correlate outline dispatch by observed agent result ([c63e1ef](https://github.com/dyphn1/Harness-everything/commit/c63e1efa299496283bffb1019983b0dd54595f64))

- **doc-reconciliation:** correlate outline dispatches through completed Agent/Task results and unique worker start/stop events while keeping live credit gated.

## [0.46.0](https://github.com/dyphn1/Harness-everything/compare/v0.45.0...v0.46.0) (2026-10-28)

### Features

* **doc-reconciliation:** add pre-draft outline review evidence lane ([ac41562](https://github.com/dyphn1/Harness-everything/commit/ac415627369fa0ecadcb19c265d7fe1052d291e1)), closes [#325](https://github.com/dyphn1/Harness-everything/issues/325)

* **doc-reconciliation:** add a dedicated pre-draft outline review lane bound to the pinned inventory and exact O→D Git cycle.

### Bug Fixes

* **doc-reconciliation:** canonicalize outline roots for windows short paths ([c508e43](https://github.com/dyphn1/Harness-everything/commit/c508e43141c684e70ee94f4c359e427706a85320))
* **doc-reconciliation:** keep legacy session-dir keying on the raw workspace root ([f39f533](https://github.com/dyphn1/Harness-everything/commit/f39f53332435e58beb2bb5b01fff3e1707dd18a2))
* **doc-reconciliation:** observe file-tool writers and deny seal-only retries ([9cbe0ea](https://github.com/dyphn1/Harness-everything/commit/9cbe0ea6b1af7bfadc2be954a6f8337be11eac0c)), closes [#325](https://github.com/dyphn1/Harness-everything/issues/325)

### Added

- **doc-governance:** declare six ADR domains (ROUTE, GATE, EVID, SONE, DOCS, DIST) and record the eight DOCS ADRs (DOCS-001 to DOCS-008) for already-in-effect document-lifecycle mechanisms.

## [0.45.0](https://github.com/dyphn1/Harness-everything/compare/v0.44.0...v0.45.0) (2026-10-27)

### Features

* **doc-lifecycle:** produce conflict-check from a full-corpus assessment ([ec596e0](https://github.com/dyphn1/Harness-everything/commit/ec596e02de554f14778f7790551b6990a50dd0b6)), closes [#325](https://github.com/dyphn1/Harness-everything/issues/325)

* **doc-lifecycle:** add complete full-corpus conflict-check evidence with snapshot-bound scope and corpus identity.

## [0.44.0](https://github.com/dyphn1/Harness-everything/compare/v0.43.1...v0.44.0) (2026-10-27)

### Features

* **governance:** accept git-aware globs in the base-owned guard ([674a96d](https://github.com/dyphn1/Harness-everything/commit/674a96d7295555926ab3bb1b8ca0204cf59dbad5)), closes [#325](https://github.com/dyphn1/Harness-everything/issues/325)

- **doc-governance:** allow regular governed-content revisions and expand base-owned governed/derived globs against Git trees, while retaining review for membership, structural, policy, trust-surface, fixture, and derived-output changes; run the guard in its own CI job.

## [0.43.1](https://github.com/dyphn1/Harness-everything/compare/v0.43.0...v0.43.1) (2026-10-27)

### Bug Fixes

* **governance:** let the guard pass governed content revisions ([31af03d](https://github.com/dyphn1/Harness-everything/commit/31af03d02475e150210cc6b5ba0e5b90fea0163e))

## [0.43.0](https://github.com/dyphn1/Harness-everything/compare/v0.42.2...v0.43.0) (2026-10-27)

### Features

* **doc-lifecycle:** add base-owned governance guard with tamper controls ([f195bc5](https://github.com/dyphn1/Harness-everything/commit/f195bc5fc5374e52cae1df69f3b9f157a21fa06c))
* **doc-lifecycle:** inventory tracked documentation ([9aaa86f](https://github.com/dyphn1/Harness-everything/commit/9aaa86fe3e2fc54efe092fe717747ae51ac1cca9))

### Bug Fixes

* **doc-lifecycle:** require review for fixture and governed content drift ([40f8ab0](https://github.com/dyphn1/Harness-everything/commit/40f8ab0e738432ea15d3ecf9c9c20aa99a8d46ff))

## [0.42.2](https://github.com/dyphn1/Harness-everything/compare/v0.42.1...v0.42.2) (2026-10-26)

### Bug Fixes

* **test:** normalize macos private tmp paths in s2b replay ([55f82b6](https://github.com/dyphn1/Harness-everything/commit/55f82b64df046a7344fa1f60898a586719858e11))

## [0.42.1](https://github.com/dyphn1/Harness-everything/compare/v0.42.0...v0.42.1) (2026-10-26)

### Bug Fixes

* **action-gate:** defer Codex PR title and body updates to host ([fd371bf](https://github.com/dyphn1/Harness-everything/commit/fd371bf16bbba7d5ecac80b18d7e3e0ee0144ed7))
* **action-gate:** honor required hints across conflicting envelopes ([ff796c9](https://github.com/dyphn1/Harness-everything/commit/ff796c9edda4565906ed4c0d2b0b14ed3ef6bbc0))
* **action-gate:** prevent codex pr mutation descriptor downgrades ([e9344de](https://github.com/dyphn1/Harness-everything/commit/e9344deb0ae38a6414944db51b2b2c40b2132c34))
* **action-gate:** retain codex pr tool identity during classification ([c170a96](https://github.com/dyphn1/Harness-everything/commit/c170a96cf856295200d2d1a62c15a552c3cb2b37))

- Codex PR title/body-only updates defer to native task scope and permissions after exact operation and argument checks; required Gate hints and high-risk fields remain gated.

## [0.42.0](https://github.com/dyphn1/Harness-everything/compare/v0.41.3...v0.42.0) (2026-10-25)

### Features

* **opencode:** wire bounded reconciliation ([039cf21](https://github.com/dyphn1/Harness-everything/commit/039cf2194ea232dc5bea715b67684a234a6a1ac4)), closes [#341](https://github.com/dyphn1/Harness-everything/issues/341) [#325](https://github.com/dyphn1/Harness-everything/issues/325)

## [0.41.3](https://github.com/dyphn1/Harness-everything/compare/v0.41.2...v0.41.3) (2026-10-25)

### Bug Fixes

* **codex:** drop format-bound task approvals ([7125220](https://github.com/dyphn1/Harness-everything/commit/71252205e469cda13744a733ff2dca6bbff5db47))

## [0.41.2](https://github.com/dyphn1/Harness-everything/compare/v0.41.1...v0.41.2) (2026-10-25)

### Bug Fixes

* **codex:** bind explicit action approvals ([eeec25c](https://github.com/dyphn1/Harness-everything/commit/eeec25c204bae89fa293e77a1d7de9e8f7135e13))

## [0.41.1](https://github.com/dyphn1/Harness-everything/compare/v0.41.0...v0.41.1) (2026-10-23)

### Bug Fixes

* **hooks:** stop counting a recorded workflow step as an edit ([#365](https://github.com/dyphn1/Harness-everything/issues/365)) ([b1beefe](https://github.com/dyphn1/Harness-everything/commit/b1beefe55f3f2b794901a4bad4fe3d0310de6745))

- Keep successful installed workflow step dispositions from advancing verification freshness while unknown workflow commands and mutations remain tracked (#365).

## [0.41.0](https://github.com/dyphn1/Harness-everything/compare/v0.40.0...v0.41.0) (2026-10-23)

### Features

* **doc-lifecycle:** check derived views with regenerate-equals ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([a27f845](https://github.com/dyphn1/Harness-everything/commit/a27f845b6666f026f407f66d916bddeeb765adac))
* **doc-lifecycle:** credit doc-check evidence through the s2a chain ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([9cb57a8](https://github.com/dyphn1/Harness-everything/commit/9cb57a8742eca48c118318eecf5690dd6daabd55))
* **doc-lifecycle:** refuse self-authored doc reviews and qualify the live host ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([9a01d9d](https://github.com/dyphn1/Harness-everything/commit/9a01d9d1f7d8beab096774309f195c90289d863c))
* **doc-lifecycle:** share documentation craft across doc skills ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([3413ece](https://github.com/dyphn1/Harness-everything/commit/3413ecee5bdea91c36e65b20e6d22e819879c053))
* **doc-lifecycle:** wire the editorial doc check end to end ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([1d70dd3](https://github.com/dyphn1/Harness-everything/commit/1d70dd3b2818fbd80683f128596d6118511d0220))
* **errors:** close the candidate-overcapture episode ([a0b8c04](https://github.com/dyphn1/Harness-everything/commit/a0b8c0402aee84bd4204f974065e275a9495021c))
* **errors:** close the checker-identity episode on executed evidence ([fc37122](https://github.com/dyphn1/Harness-everything/commit/fc371220d466aa7fd4bfbd5f1c6963451b197728))
* **errors:** record round 3 and the projection-versus-trust lesson ([11c9c15](https://github.com/dyphn1/Harness-everything/commit/11c9c15552b117b0049d22b007dc392473024a8d))
* **errors:** record round 4 of the candidate-overcapture episode ([cdafc66](https://github.com/dyphn1/Harness-everything/commit/cdafc66dc78af2d6decf5284c6e2a71cdaabc8b0))
* **errors:** record the f4 repair rounds and close the review-format episode ([9a3da41](https://github.com/dyphn1/Harness-everything/commit/9a3da41e3682807b75a8ee3158f4553f0f42f631))
* **errors:** record the first ledger consult and seed four error classes ([07ce76e](https://github.com/dyphn1/Harness-everything/commit/07ce76ef43246c755592179e7bc8aeff540608ea))

### Bug Fixes

* **doc-check:** check links and images nested in link labels ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([3ba9efb](https://github.com/dyphn1/Harness-everything/commit/3ba9efb18f384eead8087bfbe3d9fb50a3254f86))
* **doc-check:** parse nested link labels and always emit usage json ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([f6660e1](https://github.com/dyphn1/Harness-everything/commit/f6660e1d035b21b46b86d74770d9a5714fb38e86))
* **doc-check:** scan nested link labels iteratively ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([c004713](https://github.com/dyphn1/Harness-everything/commit/c004713a0c78b9db992c2eff01c331da20037c6d))
* **doc-craft:** align maintenance summary with the lifecycle spec ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([ce4224d](https://github.com/dyphn1/Harness-everything/commit/ce4224d7e4b34d9a922ee3fb498e931ce82b2b7b))
* **doc-lifecycle:** accept windows short-name paths to the installed doc-check ([1770f48](https://github.com/dyphn1/Harness-everything/commit/1770f48e1c5bff5b37c43faac556ddf17d4e7492))
* **doc-lifecycle:** bind credit to the installed doc-check implementation ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([63ad692](https://github.com/dyphn1/Harness-everything/commit/63ad692ac3deb485ea6a65ccbc42c266061c1d96))
* **doc-lifecycle:** deny trust shortcuts to compound or checker-naming commands ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([f9b3e92](https://github.com/dyphn1/Harness-everything/commit/f9b3e92611a750c0e7e5c1fec67876d6b2ce5c90))
* **doc-lifecycle:** ignore doc-check paths inside shell comments ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([5466cfb](https://github.com/dyphn1/Harness-everything/commit/5466cfb51f1f1920f560f5db01504e76646ad127))
* **doc-lifecycle:** keep generic verification when doc evidence is withdrawn ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([0c7d9d1](https://github.com/dyphn1/Harness-everything/commit/0c7d9d1c7be3dc38b4969f5a6741b08a0d468947))
* **doc-lifecycle:** keep normal sessions creditable and verify timestamps pinned ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([4489376](https://github.com/dyphn1/Harness-everything/commit/44893769c44bb14186fd5f0768124db87307b54d))
* **doc-lifecycle:** pin the shipped doc-check digest in the provider ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([dc94b4d](https://github.com/dyphn1/Harness-everything/commit/dc94b4d9301c5ad1ce136fab84a25cf2d3129be5))
* **doc-lifecycle:** re-pin the shipped doc-check after the stack merge ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([c271249](https://github.com/dyphn1/Harness-everything/commit/c271249a8a99d7e0320288af8cb086bb03f8fa1a))
* **doc-lifecycle:** recognize windows paths to the installed doc-check ([dcd2092](https://github.com/dyphn1/Harness-everything/commit/dcd209248587af36f5e8a6d9a477b85cede9bb0a))
* **doc-lifecycle:** require explicit review verdicts in host capture ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([97243e5](https://github.com/dyphn1/Harness-everything/commit/97243e5054329ef2f8d20138f41cf9b6d6d1cfdd))
* **doc-lifecycle:** route quality review into the credit chain ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([38e8fc4](https://github.com/dyphn1/Harness-everything/commit/38e8fc4de9e1b85a8428a22b31a3204faff6c45d)), closes [#quality-review](https://github.com/dyphn1/Harness-everything/issues/quality-review)
* **doc-lifecycle:** split candidate scanning on executable newlines ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([a9a8807](https://github.com/dyphn1/Harness-everything/commit/a9a88077ade6fce882e443558ab810334b8c4489))
* **doc-lifecycle:** treat only explicit command targets as doc-check candidates ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([fd3833e](https://github.com/dyphn1/Harness-everything/commit/fd3833e23e931e8a07da6689317ec32af893c45e))
* **opencode:** default-export a v2 plugin definition so opencode 2 loads the adapter ([1a8595e](https://github.com/dyphn1/Harness-everything/commit/1a8595ed90c9777e0bb1b39f78b9b9593b7b4811)), closes [#362](https://github.com/dyphn1/Harness-everything/issues/362)

- Accept an interior `~` in unquoted installed doc-check path tokens, and reject `%VAR%` expansion before identity and digest checks.

- Preserve Windows path separators while classifying installed doc-check commands, and make the OpenCode workspace-key fixture match the plugin's Windows case normalization.

- Port the OpenCode adapter to the OpenCode 2 plugin contract: the module now default-exports `{ id: "harness.enforcement", setup(ctx) }` that registers `ctx.tool.hook("execute.before|after")` and `ctx.event.subscribe()` over the OpenCode 2 domains, while keeping the named V1 `HarnessEnforcement` factory for OpenCode 1.x hosts. OpenCode 2 fails to load named-export-only plugins with `Plugin must export a default definition with an id and an effect or setup function`; the V2 load was verified live on OpenCode 2.1.3 after a global-install reload.

## [0.40.0](https://github.com/dyphn1/Harness-everything/compare/v0.39.0...v0.40.0) (2026-10-23)

### Features

* **errors:** add repository error ledger with generated index ([346716b](https://github.com/dyphn1/Harness-everything/commit/346716b14f2ac01c1968df9c3658db756fb86bf7)), closes [#325](https://github.com/dyphn1/Harness-everything/issues/325)
* **routing:** surface zoom-out for repair-loop cues ([7ff7d66](https://github.com/dyphn1/Harness-everything/commit/7ff7d6689d711a3bac9e9a25b6a42f1f30fcd3ae))

## [0.39.0](https://github.com/dyphn1/Harness-everything/compare/v0.38.0...v0.39.0) (2026-10-21)

### Features

* **doc-lifecycle:** add s2a document evidence producer and reconciliation core ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([7d54802](https://github.com/dyphn1/Harness-everything/commit/7d5480292891f4cbac126bfa4ed6dc43be9173f2))

- Ship the unwired S2a document evidence producer and reconciliation core (snapshot capture, captured config, accepted-origin adapter, expected-set reconciliation); S1 stays no-credit until S2b host integration.

### Bug Fixes

* **doc-lifecycle:** bind captured origin pin to the s2a baseline ([#353](https://github.com/dyphn1/Harness-everything/issues/353)) ([59421f4](https://github.com/dyphn1/Harness-everything/commit/59421f41a8ce2b00250c96634a4a43ae0ba782bf))
* **doc-lifecycle:** bind s2a start pin, scope progress keys, stop should/n/a gating ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([5e48a91](https://github.com/dyphn1/Harness-everything/commit/5e48a9119b511d60c23cccdbd06ca3f865d82d83))
* **doc-lifecycle:** make the s2a producer inventory portable to windows ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([f1a9fb5](https://github.com/dyphn1/Harness-everything/commit/f1a9fb50e055e9ce21782d1ede96b926f08ff486))
* **doc-lifecycle:** reconcile s2a origin identity and binary records ([#353](https://github.com/dyphn1/Harness-everything/issues/353)) ([475fcfc](https://github.com/dyphn1/Harness-everything/commit/475fcfc26cf4c16a6ed5af40bc55c09281fe98c0))
* **doc-lifecycle:** reject prototype-sensitive s2a inventory ([#353](https://github.com/dyphn1/Harness-everything/issues/353)) ([b2b93ea](https://github.com/dyphn1/Harness-everything/commit/b2b93ea3d52ab9316d679b323343b5abe0525ccd))
* **doc-lifecycle:** resolve s2a workspace identity with native realpath on windows ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([c663fd8](https://github.com/dyphn1/Harness-everything/commit/c663fd8479869d6a3c7930bd47a067d4323cb6c9)), closes [#353](https://github.com/dyphn1/Harness-everything/issues/353)
* **doc-lifecycle:** revalidate the s2a start pin at event acceptance ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([2cf466d](https://github.com/dyphn1/Harness-everything/commit/2cf466d04e52dd92f8df2b7263348287f9eef2da))

- Reject root-level `__proto__` files in S2a snapshot capture and validation instead of silently dropping their document obligations (#353).

- Bind the S2a captured origin identity to the snapshot identity (workspace, session, workflow, revision, task), the captured plan and the selected active host, so a jointly substituted origin context and provider context cannot earn credit in either reconciliation mode; bind the captured config bytes to the captured inventory (#353).

- Keep a whole-project S2a inventory usable when it contains binary records: every stored byte stays in the candidate digest, records the derive contract cannot observe are omitted from semantic derivation, and governed/derived/code/test records that cannot be decoded fail closed as inventory-unsupported (#353).

- Reject S2a document evidence when the captured origin commit disagrees with the hashed baseline, including joint provider/context commit replacement; also reject inconsistent roots within the snapshot (#353).

## [0.38.0](https://github.com/dyphn1/Harness-everything/compare/v0.37.0...v0.38.0) (2026-10-21)

### Features

* **doc-lifecycle:** add default-off s1 document reconciliation gate ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([8903435](https://github.com/dyphn1/Harness-everything/commit/8903435efa04e0e142a70d26caa9c0c4b78a7834)), closes [#341](https://github.com/dyphn1/Harness-everything/issues/341)

- Ship default-OFF Phase 3b S1 scope assessment and no-credit runtime gate (opt in with `HARNESS_DOC_RECONCILIATION_PILOT=1`); S2 pending (S3 shipped in 0.37.0), E1 not started.

### Bug Fixes

* **doc-lifecycle:** keep the stop decision when the session store is unwritable ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([8c8d6fa](https://github.com/dyphn1/Harness-everything/commit/8c8d6faa7a3fc9b239dbe520981b69f99d0b6c90))
* **doc-lifecycle:** scope stop persistence recovery to an actual withheld pilot run ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([0f766ef](https://github.com/dyphn1/Harness-everything/commit/0f766efe67a76606144ae97ad703e0789ab4bce8))
* **doc-lifecycle:** withhold on config scope change and failed withholding writes ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([dc04db8](https://github.com/dyphn1/Harness-everything/commit/dc04db8d573339604f32a28ec1a8a65fcffe10a1))

## [0.37.0](https://github.com/dyphn1/Harness-everything/compare/v0.36.4...v0.37.0) (2026-10-21)

### Features

* **doc-lifecycle:** add pure advisory doc provider suggestions ([#325](https://github.com/dyphn1/Harness-everything/issues/325)) ([cffe1d2](https://github.com/dyphn1/Harness-everything/commit/cffe1d277375adc318f3d0d52267e94d3f3253f0))

- Ship the S3 pure advisory provider suggestion function (`suggestDocProviders`) with strict validation and active-step filtering; it is not wired into workflow integration yet.

## [0.36.4](https://github.com/dyphn1/Harness-everything/compare/v0.36.3...v0.36.4) (2026-10-21)

### Documentation

* **doc-evidence:** define role-scoped read consistency, compatibility traces, and Phase 0 conformance limits

* **doc-evidence:** document the Phase 0C read-boundary enforcement method (isolation checks plus an AST structural supplement), its scope and its named compatibility exceptions

* **doc-workflow:** document #325 Phase 3b preparation contracts and fingerprint-qualified expected-RED fixtures; runtime remains gated on #341 E0

### Bug Fixes

* **doc-evidence:** isolate selected boundary controls from unrelated sensitivity subprocesses, use disposable checker/input snapshots to avoid pipe handoff stalls, and retain control failure assertions and exception details

## [0.36.3](https://github.com/dyphn1/Harness-everything/compare/v0.36.2...v0.36.3) (2026-10-20)

### Bug Fixes

* **project-docs:** reject non-string required fields and unsafe init paths ([#331](https://github.com/dyphn1/Harness-everything/issues/331)) ([685df07](https://github.com/dyphn1/Harness-everything/commit/685df076a84a7c336a4ce3c9e06f97ebae2bd8b8))
* **project-docs:** stop host-only init from overwriting malformed manifests ([#331](https://github.com/dyphn1/Harness-everything/issues/331)) ([93df52c](https://github.com/dyphn1/Harness-everything/commit/93df52c94f2f55df828a0176fb7bf533c412fc6c))

## [0.36.2](https://github.com/dyphn1/Harness-everything/compare/v0.36.1...v0.36.2) (2026-10-20)

### Bug Fixes

* **doc-lifecycle:** honor poisoned shared destinations inside metadata ([2c69247](https://github.com/dyphn1/Harness-everything/commit/2c69247c3a2e108df945fc91c68fb060ac04e058)), closes [#340](https://github.com/dyphn1/Harness-everything/issues/340)
* **doc-lifecycle:** keep rejected destination snapshots single-read ([f49b253](https://github.com/dyphn1/Harness-everything/commit/f49b25318f4022d241d91051e1daa51ef61cdff2)), closes [#340](https://github.com/dyphn1/Harness-everything/issues/340)
* **doc-lifecycle:** single-read the whole-baseline and destination digests ([063a00b](https://github.com/dyphn1/Harness-everything/commit/063a00b4f97c147299a63d7b9b82fc2cbae87bc0)), closes [#340](https://github.com/dyphn1/Harness-everything/issues/340)

* **doc-evidence:** keep rejected rename destination snapshots single-read, so a throwing or unusable destination digest getter is never re-read and its later values never reach the capture or audit identity, including shared destinations where a poisoned destination is honored inside metadata validation and wins in the audit

* **doc-evidence:** restrict the validated source-absence audit shortcut to applicable obligations and require every accepted entry sharing a rename destination to agree on the validated own digest, so inapplicable audit identity keeps the legacy read and contradictory shared-destination snapshots fail closed

* **doc-evidence:** read the whole-baseline `baseline.digest` and the rename destination's own digest exactly once and validate that captured scalar, so a stateful getter cannot pass validation as one value while evidence binds its later value; identity and destination inspection failures fail closed as structured metadata errors instead of escaping the checker

## [0.36.1](https://github.com/dyphn1/Harness-everything/compare/v0.36.0...v0.36.1) (2026-10-20)

### Bug Fixes

* **doc-lifecycle:** bind baseline-annotated candidate evidence to captured snapshot ([9852f0c](https://github.com/dyphn1/Harness-everything/commit/9852f0ca5f6460b53d292f88e65663a621a6e5b8)), closes [#335](https://github.com/dyphn1/Harness-everything/issues/335)
* **doc-lifecycle:** bind deleted and renamed evidence to baseline ([8900c6e](https://github.com/dyphn1/Harness-everything/commit/8900c6eb452a8d0812b97498bf1c65ddc4bf40e3)), closes [#335](https://github.com/dyphn1/Harness-everything/issues/335) [#335](https://github.com/dyphn1/Harness-everything/issues/335)
* **doc-lifecycle:** capture mixed-scope candidate digests before binding ([bf34bde](https://github.com/dyphn1/Harness-everything/commit/bf34bdee56684f05b6e3a75aca467204b18eb606))
* **doc-lifecycle:** capture the validated per-path baseline digest once ([8c67129](https://github.com/dyphn1/Harness-everything/commit/8c67129c91079d0c148390feb8a55acebece89b7)), closes [#335](https://github.com/dyphn1/Harness-everything/issues/335)
* **doc-lifecycle:** carry validated baseline absence and rename destination snapshot ([4800a75](https://github.com/dyphn1/Harness-everything/commit/4800a75df8bdcb6a8e9f6b771c0a594386047d7e)), closes [#335](https://github.com/dyphn1/Harness-everything/issues/335)
* **doc-lifecycle:** close applicable-only absence and shared-destination gaps ([56f3094](https://github.com/dyphn1/Harness-everything/commit/56f3094203c766f1dfc08e5ae32a2ad48dc8bffb)), closes [#335](https://github.com/dyphn1/Harness-everything/issues/335)
* **doc-lifecycle:** defer candidate inventory prototype check to baseline obligations ([ef70db3](https://github.com/dyphn1/Harness-everything/commit/ef70db3e3a70e0b054400f844bb2d30ccda531a5))
* **doc-lifecycle:** gate destination snapshot on applicability and guard entry inspection ([4cdb97c](https://github.com/dyphn1/Harness-everything/commit/4cdb97c2a8b83bbb3b84a6febbcb434063e6a3c8)), closes [#335](https://github.com/dyphn1/Harness-everything/issues/335)
* **doc-lifecycle:** harden rename destination and malformed inventory evidence ([2882f02](https://github.com/dyphn1/Harness-everything/commit/2882f0279443a5f23064ca5f96de935bc1589dae))
* **doc-lifecycle:** key the baseline audit mirror on the validated path snapshot ([7217b3a](https://github.com/dyphn1/Harness-everything/commit/7217b3af60cb9b1420d8629877eaf40458b4793b)), closes [#335](https://github.com/dyphn1/Harness-everything/issues/335)
* **doc-lifecycle:** reject non-plain candidate inventories for baseline evidence ([e3cd088](https://github.com/dyphn1/Harness-everything/commit/e3cd0880a90130c612e1b63ceb79ac0f7a5517ba)), closes [#335](https://github.com/dyphn1/Harness-everything/issues/335)
* **doc-lifecycle:** reject unknown candidate inventories for baseline evidence ([2d8a501](https://github.com/dyphn1/Harness-everything/commit/2d8a501b0d3a8935e346bc88ea45535f040451c7)), closes [#335](https://github.com/dyphn1/Harness-everything/issues/335)
* **doc-lifecycle:** require own-key baseline evidence and scoped rename targets ([a464414](https://github.com/dyphn1/Harness-everything/commit/a464414a6f7cd15276c37130fca6f9499364ff97))

* **doc-evidence:** bind deleted and renamed baseline paths to trusted per-path digest evidence while keeping candidate paths exact

* **doc-evidence:** reject absent, malformed, or non-plain-object top-level candidate inventories for baseline-only obligations while keeping explicit empty and null-prototype inventories valid

* **doc-evidence:** defer the candidate-inventory prototype check to applicable baseline-only obligations and treat a throwing prototype trap as unknown inventory, so unrelated obligations are never aborted

* **doc-evidence:** bind baseline-annotated mixed scopes and rename destinations to the captured candidate snapshot for evidence binding, the audit identity, and stale diagnostics, so a later-throwing or later-changing digest accessor cannot disagree with the digest that bound evidence

* **doc-evidence:** carry the metadata-validated rename destination digest and baseline-path source-absence proof through capture and binding, so a candidate inventory that answers consistently during validation is never re-inspected and cannot abort the check or drift the audit key

* **doc-evidence:** gate the rename destination snapshot on applicability and guard baselinePaths entry inspection, so inapplicable audit identity reports the first legacy digest value and a throwing entry getter or descriptor trap fails the entry closed instead of escaping the checker

* **doc-evidence:** capture the validated per-path baseline digest during metadata and drive the audit mirror, stale-baseline diagnostics, and binding from that snapshot, so a stateful baseline getter cannot bind a record against a value it started returning only after validation and a throwing inspection is a metadata error instead of an escape

* **doc-evidence:** key the baseline audit mirror by the metadata-validated path snapshot instead of re-reading `baselinePaths[].path`, so a stateful path accessor read during validation can never make a passing result describe a different baseline identity

## [0.36.0](https://github.com/dyphn1/Harness-everything/compare/v0.35.0...v0.36.0) (2026-10-18)

### Features

* **verify:** add one-shot local gate runner and portability lint ([af1ef16](https://github.com/dyphn1/Harness-everything/commit/af1ef164c1f05e8779160f010cc20a1a122ea69e))

### Bug Fixes

* **opencode-plugin:** give idle verification a real budget instead of a 60s cap ([60973f0](https://github.com/dyphn1/Harness-everything/commit/60973f0afb5f5fdb450620aaff5ab5d5138f9976))
* **opencode-plugin:** keep both streams in signatures, timeout only on budget expiry ([fa65afe](https://github.com/dyphn1/Harness-everything/commit/fa65afe0bf358fa4f35a787227d31901cdee700a))
* **opencode-plugin:** keep Jest Console payload lines out of failure markers ([2e1f0bb](https://github.com/dyphn1/Harness-everything/commit/2e1f0bb0eeddcac9c4c77991040873d2b5f5ca23))
* **opencode-plugin:** rank test-level failure markers over suite-level context ([46811a1](https://github.com/dyphn1/Harness-everything/commit/46811a1389bda7fe9aa88f280d9d44a4cc3e98e5))
* **opencode:** recognize indented Mocha failure markers ([1041493](https://github.com/dyphn1/Harness-everything/commit/1041493eeea2f25030e0218d89e607a3f4e48bab))
* **opencode:** respect Jest Console indentation when parsing failure markers ([cd38f1e](https://github.com/dyphn1/Harness-everything/commit/cd38f1eba564025641c47776ea540c83629f2428))
* **verify:** classify verification outcomes and normalize breaker signatures ([e2ea651](https://github.com/dyphn1/Harness-everything/commit/e2ea6511ca3c400b8f94086a8496af20a8a1823b))
* **verify:** close portability-lint and verify-all review gaps ([05e2d8c](https://github.com/dyphn1/Harness-everything/commit/05e2d8ca0f4328426c60ffc4e66804358cd86941))

## [0.35.0](https://github.com/dyphn1/Harness-everything/compare/v0.34.0...v0.35.0) (2026-10-18)

### Features

* **doc-lifecycle:** add phase 3a doc-change obligation derivation and evidence producer ([61590e1](https://github.com/dyphn1/Harness-everything/commit/61590e1e4ee39652964df5120ded085cd5cf6ecc)), closes [#325](https://github.com/dyphn1/Harness-everything/issues/325) [#325](https://github.com/dyphn1/Harness-everything/issues/325)

### Bug Fixes

* **doc-lifecycle:** address review findings on phase 3a ([#334](https://github.com/dyphn1/Harness-everything/issues/334)) ([3a0f3ae](https://github.com/dyphn1/Harness-everything/commit/3a0f3aec6461cd0570c8b1de7a93dd37419a5fda)), closes [#335](https://github.com/dyphn1/Harness-everything/issues/335) [#325](https://github.com/dyphn1/Harness-everything/issues/325)
* **doc-lifecycle:** close phase 3a review round 2 gaps ([#334](https://github.com/dyphn1/Harness-everything/issues/334)) ([643c489](https://github.com/dyphn1/Harness-everything/commit/643c4899a0f43d3c27fcc26dae06c0b5b421a657)), closes [#325](https://github.com/dyphn1/Harness-everything/issues/325)
* **doc-lifecycle:** close phase 3a review round 3 gaps ([#334](https://github.com/dyphn1/Harness-everything/issues/334)) ([ccb7c48](https://github.com/dyphn1/Harness-everything/commit/ccb7c487fa67415f8ef183fba7484b237b558c93)), closes [#325](https://github.com/dyphn1/Harness-everything/issues/325)
* **doc-lifecycle:** harden requirement identity and revision evidence ([a4c1d03](https://github.com/dyphn1/Harness-everything/commit/a4c1d03db1b0c6ec0315c0b9e9c1a65d2437adbb))
* **doc-lifecycle:** preserve requirement resolution and trigger scope ([352ceb3](https://github.com/dyphn1/Harness-everything/commit/352ceb31a28cda92f88a0d7ab64381aa907c2ee3))
* **doc-lifecycle:** retain changed citations and decision obligations ([c68cf40](https://github.com/dyphn1/Harness-everything/commit/c68cf40a4b188169a98cbb66d511a2c5561cdde4))

* **doc-obligations:** keep changed REQ citations in unknown sync scope and recognize indented Decision headings

* **doc-obligations:** keep title-only REQ test edits out of new-test and assertion scope

* **doc-obligations:** reject PRD revision identities not chained to the base declaration

* **doc-obligations:** keep unrelated REQ-citing tests out of requirement-sync scope

* **doc-evidence:** keep unresolved requirement identities out of observed requirement-sync failures

## [0.34.0](https://github.com/dyphn1/Harness-everything/compare/v0.33.0...v0.34.0) (2026-10-17)

### Features

* **doc-lifecycle:** add repeatable --changed-path for comma-containing filenames ([d807f16](https://github.com/dyphn1/Harness-everything/commit/d807f16553e67090435b21a001bd17169015c539))
* **doc-lifecycle:** lint governed docs and build a deterministic index ([5cf3f38](https://github.com/dyphn1/Harness-everything/commit/5cf3f387ef9e19001db12469178e8bb05e3bd7b7)), closes [#325](https://github.com/dyphn1/Harness-everything/issues/325) [#325](https://github.com/dyphn1/Harness-everything/issues/325)
* **doc-lifecycle:** validate contract-style immutable prd revisions ([730f076](https://github.com/dyphn1/Harness-everything/commit/730f0767c84681fcc41b4bdca55d603cbbb30121)), closes [rN#REQ](https://github.com/dyphn1/rN/issues/REQ) [#325](https://github.com/dyphn1/Harness-everything/issues/325)
* **project-docs:** load host-neutral project-docs.json with validated selection ([0be0d7b](https://github.com/dyphn1/Harness-everything/commit/0be0d7b001e185b8fff427f6219d0dc20f3a8b6d)), closes [#325](https://github.com/dyphn1/Harness-everything/issues/325)

### Bug Fixes

* **doc-lifecycle:** apply per-source prd authority and freeze approved revisions ([1647253](https://github.com/dyphn1/Harness-everything/commit/1647253b9984cde2d121d2b01ba24281af4afbee))
* **doc-lifecycle:** bind activation path, keep historical retirement and scope reads ([1c7f9ef](https://github.com/dyphn1/Harness-everything/commit/1c7f9efbad7cd7128a263ce560ce6a60daaf9dc9)), closes [#325](https://github.com/dyphn1/Harness-everything/issues/325)
* **doc-lifecycle:** derive index authority from the validated effective prefix ([b7be1e7](https://github.com/dyphn1/Harness-everything/commit/b7be1e79311428dab01544263208d804c4ab9937))
* **doc-lifecycle:** enforce d6.9 on added or changed prds ([b2404aa](https://github.com/dyphn1/Harness-everything/commit/b2404aacbd219a9e3d7540d8daff78f8b7c1e0a5)), closes [#325](https://github.com/dyphn1/Harness-everything/issues/325)
* **doc-lifecycle:** freeze legacy frontmatter against a trusted base ([faa3ef3](https://github.com/dyphn1/Harness-everything/commit/faa3ef300d6a917e3b52841518b229708a5b5c58))
* **doc-lifecycle:** harden cli inputs and offline authority found by code-review dogfood ([4d30f54](https://github.com/dyphn1/Harness-everything/commit/4d30f54a9ca17bf99aed0ad04b17b0e27ba1b40a)), closes [#329](https://github.com/dyphn1/Harness-everything/issues/329) [PRD#REQ](https://github.com/dyphn1/PRD/issues/REQ)
* **doc-lifecycle:** keep --changed-path outer whitespace through normalization ([f8afa0d](https://github.com/dyphn1/Harness-everything/commit/f8afa0d170c73c95cfb741c818a4baf1b42c6e24))
* **doc-lifecycle:** ship config validator with harness-everything; keep new prd governance strict ([e54660d](https://github.com/dyphn1/Harness-everything/commit/e54660da05ac704a429d1137ef567b2949ec5df2))
* **project-docs:** reject config globs with empty path segments ([d9445f5](https://github.com/dyphn1/Harness-everything/commit/d9445f5013471c2bcd11410c16a1b3d529d4f072))
* **project-docs:** reject whitespace init values and non-canonical globs ([bf4e20f](https://github.com/dyphn1/Harness-everything/commit/bf4e20fd507a596e9d77b6808f60f12f2474413f)), closes [#325](https://github.com/dyphn1/Harness-everything/issues/325)
* **project-docs:** stop inferring selected config and init the project file ([34bbfee](https://github.com/dyphn1/Harness-everything/commit/34bbfeed2ba79b96c84e3f7d87a603b2c5c65f8e)), closes [#325](https://github.com/dyphn1/Harness-everything/issues/325)

## [0.33.0](https://github.com/dyphn1/Harness-everything/compare/v0.32.0...v0.33.0) (2026-10-17)

### Features

* **code-review:** add evidence-tiered independent review skill ([#329](https://github.com/dyphn1/Harness-everything/issues/329)) ([2acb220](https://github.com/dyphn1/Harness-everything/commit/2acb22098a5fc360306b0ed34fa3ddcf21592fea))

### Bug Fixes

* **code-review:** register the code-review binding so review steps can load it ([acb766a](https://github.com/dyphn1/Harness-everything/commit/acb766aea36361262f3536db36069265aa66d871))

## [0.32.0](https://github.com/dyphn1/Harness-everything/compare/v0.31.3...v0.32.0) (2026-10-17)

### Features

* **workflow:** add declarative step-type registry with doc-change ([#326](https://github.com/dyphn1/Harness-everything/issues/326)) ([aca941a](https://github.com/dyphn1/Harness-everything/commit/aca941ae704da48653d9f4d2654496e399e62fbc))

### Bug Fixes

* **workflow:** keep registry-independent commands working when the registry fails ([46900fd](https://github.com/dyphn1/Harness-everything/commit/46900fd4c8342163b1c5013a0d7e14dca920c560))
* **workflow:** restore record-plan spacing and state registry revision policy ([a5283cd](https://github.com/dyphn1/Harness-everything/commit/a5283cd203ea664b59659bdf7fd101ad27972ed9))

## [0.31.3](https://github.com/dyphn1/Harness-everything/compare/v0.31.2...v0.31.3) (2026-10-16)

### Bug Fixes

* **codex:** build runtime from tracked files and check previous runtime ([6bbb2c4](https://github.com/dyphn1/Harness-everything/commit/6bbb2c4c21c8bdecc69148e19126d0fe2b168328)), closes [#323](https://github.com/dyphn1/Harness-everything/issues/323)
* **codex:** guard stale-lock reclaim with token checks ([abf4026](https://github.com/dyphn1/Harness-everything/commit/abf40263766c33619f8a2c62dd3c16752774b654)), closes [#323](https://github.com/dyphn1/Harness-everything/issues/323)
* **codex:** retain compat runtimes and isolate test installs ([c5ee4e8](https://github.com/dyphn1/Harness-everything/commit/c5ee4e8c54dec758d77625913f1096aa281626a6))
* **codex:** scope source guards and isolate test runner homes ([c9cf30b](https://github.com/dyphn1/Harness-everything/commit/c9cf30b6bb1a336f4eff03037de0e08ab7bf49e7))
* **codex:** serialize compat installs on an owner lock ([b67e1c0](https://github.com/dyphn1/Harness-everything/commit/b67e1c0b95f16d0eae37485ab23ae4dfb1dc954a)), closes [#323](https://github.com/dyphn1/Harness-everything/issues/323) [#323](https://github.com/dyphn1/Harness-everything/issues/323)

- Codex source guards ignore unrelated repository dirtiness and untracked packaged copies; test runners isolate child HOME and CODEX_HOME directories (#323).

- Codex compatibility runtimes copy only Git-tracked plugin files, so ignored files cannot enter the runtime and do not block installs; `codex-hooks status` reports a missing or modified previous runtime as unhealthy, and the mechanism test fixture uses a portable Git config on Windows (#323).

- Codex compatibility install/update/uninstall serialize on an owner lock so concurrent installs cannot garbage-collect each other's current runtime; stale-lock recovery is guarded and token-checked so it cannot remove a live holder's lock (#323).

- Codex compatibility updates retain the current and previous runtime, reject unreleased checkout sources without explicit opt-in, and isolate plugin-sync tests from the real user hook installation (#323).

### Documentation

* **workflow:** document blocked Fable recovery by revising the stage map while retaining approved requirements (#316).

* **fable:** align execution phases with correlated workflow stages and scope the legacy/manual path (#317).

## [0.31.2](https://github.com/dyphn1/Harness-everything/compare/v0.31.1...v0.31.2) (2026-10-15)

### Bug Fixes

* **cli:** support successful workflow disposition help ([2bf55f9](https://github.com/dyphn1/Harness-everything/commit/2bf55f92d9a6ffab5e41152dfb38a5ef01659f05)), closes [#310](https://github.com/dyphn1/Harness-everything/issues/310) [#310](https://github.com/dyphn1/Harness-everything/issues/310)

* **workflow:** make `workflow-disposition --help` and `-h` print usage successfully (#310).

### Security

* **deps:** update the locked `fast-uri` transitive dependency to patched version 3.1.8 (#309).

## [0.31.1](https://github.com/dyphn1/Harness-everything/compare/v0.31.0...v0.31.1) (2026-10-13)

### Bug Fixes

* **verify:** pin wrapped checks to stable cd targets and declared cwd ([527b746](https://github.com/dyphn1/Harness-everything/commit/527b746d09db0db1a0b9310f1831bcaf312b1bf0)), closes [#307](https://github.com/dyphn1/Harness-everything/issues/307) [#306](https://github.com/dyphn1/Harness-everything/issues/306)
* **verify:** recognize safe host cwd wrappers as verification evidence ([de7953f](https://github.com/dyphn1/Harness-everything/commit/de7953f9562bf4d31984cecf053725e1b4219eb2)), closes [#306](https://github.com/dyphn1/Harness-everything/issues/306)

* **verify:** recognize a validated in-root host `cd <workspace> && <check>` prelude (Claude Code Windows Bash) as verification evidence for exactly one plain check; chaining, redirection, substitution, and out-of-root targets still never count, and verification evidence now requires a confirmed `PostToolUse` or zero exit (#306). Only CDPATH-stable `cd` targets (absolute or explicit `./`/`../`) are accepted, and a declared `.harness/verify.json` check counts only when run in its declared `cwd` (#307 review).

## [0.31.0](https://github.com/dyphn1/Harness-everything/compare/v0.30.10...v0.31.0) (2026-10-13)

### Features

* **workflow:** bind knowledge to active steps ([cc673fc](https://github.com/dyphn1/Harness-everything/commit/cc673fc3d580e4e4d6d9017b59846ea85da3c489)), closes [#297](https://github.com/dyphn1/Harness-everything/issues/297)

* **workflow:** replace topology-wide skill/reference pushes with ordered active-step bindings; carry the same contract through dependency-ready Fable stages while keeping hooks and Stop fail-open (#297).

### Bug Fixes

* **workflow:** reject malformed binding arrays ([2faa451](https://github.com/dyphn1/Harness-everything/commit/2faa4514f213afac383ca4bf70ad086e68690216))
* **workflow:** resolve binding availability against real files ([d65f34d](https://github.com/dyphn1/Harness-everything/commit/d65f34d597f60c9bf01f5feabb9b1b26c754e221)), closes [#303](https://github.com/dyphn1/Harness-everything/issues/303)
* **workflow:** scope workspace bindings and keep signals on recompose ([8ad41ac](https://github.com/dyphn1/Harness-everything/commit/8ad41ac28aec84ab1373e305aeb35c3bf5423291)), closes [#303](https://github.com/dyphn1/Harness-everything/issues/303)

* **router:** emit normalized knowledge signals as requirement-composition inputs and preserve bounded Fable lookup behavior across #294–#296.

* **workflow:** resolve step/stage binding availability against real files (workspace references stay workspace-scoped; only recognized Harness bindings search installed plugin layouts); preserve knowledge signals across strategy recomposition; keep self-evolved manifest skills discoverable as metadata-only ids; positive skill evals assert skill-specific candidate bindings (#303 review).

* **workflow:** reject present non-array required/optional binding declarations before accepting a requirement plan, preserving workflow state on invalid input (#303 review).

### Changes

* **test:** isolate verification fixtures from an inherited project-check recursion guard while preserving explicit guard coverage.

## [0.30.10](https://github.com/dyphn1/Harness-everything/compare/v0.30.9...v0.30.10) (2026-10-13)

### Bug Fixes

* **codex:** address observation review findings ([b869cfb](https://github.com/dyphn1/Harness-everything/commit/b869cfbdb44172ee88ad6ae3f76e29c8da6e9da8))
* **codex:** sync hooks and recover turn labels ([d29112e](https://github.com/dyphn1/Harness-everything/commit/d29112e15ac255c5ded6fcf2aab3a21c710b3def)), closes [#304](https://github.com/dyphn1/Harness-everything/issues/304)
* **codex:** validate sources and report import failures ([3f57b8b](https://github.com/dyphn1/Harness-everything/commit/3f57b8b376bfd437c8cff6ddbe4ddbf036380198)), closes [#304](https://github.com/dyphn1/Harness-everything/issues/304)

* **codex:** keep compatibility hooks and session labels in sync

## [0.30.9](https://github.com/dyphn1/Harness-everything/compare/v0.30.8...v0.30.9) (2026-10-08)

### Bug Fixes

* **system-one:** cover Windows Node 23 shutdown regression ([75ef983](https://github.com/dyphn1/Harness-everything/commit/75ef9833e4fcfb697c8323836f08eed3dfc7ff8d))
* **test:** correct Windows Node version policy regex ([c0b63cc](https://github.com/dyphn1/Harness-everything/commit/c0b63cc3f18dc7126e4680f4fa7682ea2a4729ef))

## [0.30.8](https://github.com/dyphn1/Harness-everything/compare/v0.30.7...v0.30.8) (2026-10-07)

### Bug Fixes

* **fable:** align discipline side effects ([#275](https://github.com/dyphn1/Harness-everything/issues/275) [#277](https://github.com/dyphn1/Harness-everything/issues/277)) ([8aa4c99](https://github.com/dyphn1/Harness-everything/commit/8aa4c99778c7f2c70e3ca434fce9ff34d30e7ea7))
* **fable:** compact contract and preserve advisory divergence ([81a97ad](https://github.com/dyphn1/Harness-everything/commit/81a97ad82c131f406aa2000bcda15e8819802744))
* **fable:** make build divergence advisory ([#275](https://github.com/dyphn1/Harness-everything/issues/275)) ([45aa418](https://github.com/dyphn1/Harness-everything/commit/45aa418b596e6bb11f8f9a08e0217923263c7594))
* **fable:** make commit boundaries permission-aware ([#277](https://github.com/dyphn1/Harness-everything/issues/277)) ([c778dd4](https://github.com/dyphn1/Harness-everything/commit/c778dd4f98b3ac4ecd375e2173d0bc839083b153))
* **fable:** restore semantic contract strength ([df80aa0](https://github.com/dyphn1/Harness-everything/commit/df80aa0d9dac9391258b990329e816f5c06af826))
* **fable:** restore Waza-compliant contract structure ([e26ffdf](https://github.com/dyphn1/Harness-everything/commit/e26ffdf68d1e492202e131eeebf57665e0e2c269))
* **fable:** sync compact contract ([946bb27](https://github.com/dyphn1/Harness-everything/commit/946bb27622f6244d55ddd352955ebe2210878278))
* **fable:** sync discipline side effects ([#275](https://github.com/dyphn1/Harness-everything/issues/275) [#277](https://github.com/dyphn1/Harness-everything/issues/277)) ([e0205c2](https://github.com/dyphn1/Harness-everything/commit/e0205c2063e745a47a58eb70959bfda67e1eebe2))
* **fable:** sync divergence contract ([#275](https://github.com/dyphn1/Harness-everything/issues/275)) ([f225241](https://github.com/dyphn1/Harness-everything/commit/f225241fe201f5468d58283396a96b3f703d8160))
* **fable:** sync permission-aware commits ([#277](https://github.com/dyphn1/Harness-everything/issues/277)) ([78b7a32](https://github.com/dyphn1/Harness-everything/commit/78b7a32ba61f759d82ca8d61e297239062ed713c))
* **fable:** sync semantic contract strength ([01a665d](https://github.com/dyphn1/Harness-everything/commit/01a665d6f95da0d250e4d080409e0ebba8756af7))
* **fable:** sync Waza-compliant contract ([74619c0](https://github.com/dyphn1/Harness-everything/commit/74619c00c3f1d76438f168dee1353e9fd4a112ef))
* **git:** compact authorized commit contract ([cd3a3eb](https://github.com/dyphn1/Harness-everything/commit/cd3a3eb1978778c372be03c4611b50fb570ba802))
* **git:** require commit authorization ([#277](https://github.com/dyphn1/Harness-everything/issues/277)) ([e91f90c](https://github.com/dyphn1/Harness-everything/commit/e91f90cc472ca0310f3bfdbd4fede3f1c89b6884))
* **git:** restore MUST SHOULD contract strength ([353ff80](https://github.com/dyphn1/Harness-everything/commit/353ff80ee2a17894b76799e96c6a2128a67aa7ee))
* **git:** restore Waza-compliant contract structure ([4e0db0a](https://github.com/dyphn1/Harness-everything/commit/4e0db0a173c0fa42695e0cbccf963186dbee1d35))
* **git:** sync commit authorization ([#277](https://github.com/dyphn1/Harness-everything/issues/277)) ([168fd1f](https://github.com/dyphn1/Harness-everything/commit/168fd1f69eed2f3246ca0eb2b7f5e457a1f8891d))
* **git:** sync compact commit contract ([f4bd248](https://github.com/dyphn1/Harness-everything/commit/f4bd2487d04e934014acb264275e1b694053364f))
* **git:** sync MUST SHOULD contract strength ([f2e01f3](https://github.com/dyphn1/Harness-everything/commit/f2e01f32a6174ea14c90751344a9357c32db2b2c))
* **git:** sync Waza-compliant contract ([dc73922](https://github.com/dyphn1/Harness-everything/commit/dc73922f7a2ac708ae319dfd29d3c57ccccfb3ba))
* **grill:** compact explicit handoff contract ([8aa0f3e](https://github.com/dyphn1/Harness-everything/commit/8aa0f3effbc523c1951a3f3697cb4939eab01b99))
* **grill:** preserve explicit docs handoff ([#274](https://github.com/dyphn1/Harness-everything/issues/274)) ([8cc7b4f](https://github.com/dyphn1/Harness-everything/commit/8cc7b4fe84fb628234d2142d4c12d6748aa23bbd))
* **grill:** preserve explicit spec handoff ([#274](https://github.com/dyphn1/Harness-everything/issues/274)) ([ffd3f45](https://github.com/dyphn1/Harness-everything/commit/ffd3f455c45049437a15c7ca69b686b5a155412c))
* **grill:** sync compact handoff contract ([900f03a](https://github.com/dyphn1/Harness-everything/commit/900f03a9c0fc6a14d6ce525ae6edd3fab6c27967))
* **grill:** sync explicit docs handoff ([#274](https://github.com/dyphn1/Harness-everything/issues/274)) ([3501bc5](https://github.com/dyphn1/Harness-everything/commit/3501bc54fb1fc905a366f6f26d816ca9b1157503))
* **grill:** sync explicit spec handoff ([#274](https://github.com/dyphn1/Harness-everything/issues/274)) ([4bf3c58](https://github.com/dyphn1/Harness-everything/commit/4bf3c58ac7f333eaf3a263ba1c61d5ea9c27a765))

## [0.30.7](https://github.com/dyphn1/Harness-everything/compare/v0.30.6...v0.30.7) (2026-10-07)

### Bug Fixes

* **action-gate:** reject dynamic scratch-target exemptions ([#283](https://github.com/dyphn1/Harness-everything/issues/283)) ([f722968](https://github.com/dyphn1/Harness-everything/commit/f722968021846a804fa8fceaddd9983addff51e7))
* **action-gate:** use explicit shell-expansion marker check ([f02a105](https://github.com/dyphn1/Harness-everything/commit/f02a105e007104d20cde8fe46d24668624f7b343))
* **action-gate:** use explicit shell-expansion marker check ([bedf24b](https://github.com/dyphn1/Harness-everything/commit/bedf24b1d2774e1d997f4b5c3f1f5d3c90694311))
* **fable:** keep advisory replan contract within skill token budget ([b593c49](https://github.com/dyphn1/Harness-everything/commit/b593c49862d779f20919f8f1a7ff72043d76b637))
* **fable:** keep advisory replan contract within skill token budget ([da6c5e8](https://github.com/dyphn1/Harness-everything/commit/da6c5e8f238d5dcae9632a5db0e71786d7dc5fe7))
* **fable:** make replan guidance non-blocking ([#273](https://github.com/dyphn1/Harness-everything/issues/273)) ([64de668](https://github.com/dyphn1/Harness-everything/commit/64de668e91300e1c7f68ca07ebb08d87b5595c1c))
* **fable:** make replan guidance non-blocking ([#273](https://github.com/dyphn1/Harness-everything/issues/273)) ([241cf46](https://github.com/dyphn1/Harness-everything/commit/241cf461baca6a6e739aa5114330ac1e20c0195b))
* **fable:** make replan guidance non-blocking ([#273](https://github.com/dyphn1/Harness-everything/issues/273)) ([d834d9f](https://github.com/dyphn1/Harness-everything/commit/d834d9fffbae5d40583c1e0e41a1da1f03531382))
* **fable:** make replan guidance non-blocking ([#273](https://github.com/dyphn1/Harness-everything/issues/273)) ([1430afe](https://github.com/dyphn1/Harness-everything/commit/1430afe9a96a1b849d18982644193bf7251264b1))
* **fable:** preserve per-stage artifact and pass-check contract ([2c4feaf](https://github.com/dyphn1/Harness-everything/commit/2c4feafd503881296a8b656d2b6c8257db68be41))
* **fable:** preserve per-stage artifact and pass-check contract ([d88a0b6](https://github.com/dyphn1/Harness-everything/commit/d88a0b6b054ca0810563519eed2a1d494c8b3e15))
* **fable:** remove remaining two-replan caps from fable references ([63f9263](https://github.com/dyphn1/Harness-everything/commit/63f9263f3dd712c39ec49aa977e0229dc750bb52))
* **find-skills:** retain authority boundary in reference contract ([#276](https://github.com/dyphn1/Harness-everything/issues/276)) ([9a5ed99](https://github.com/dyphn1/Harness-everything/commit/9a5ed99737be4fe0b8631370379eead2d54f6bf9))
* **find-skills:** retain authority boundary in reference contract ([#276](https://github.com/dyphn1/Harness-everything/issues/276)) ([3e41033](https://github.com/dyphn1/Harness-everything/commit/3e410339df82dafccd2cef094b00e4efd7f4e2d7))
* **find-skills:** retain authority boundary in skill contract ([#276](https://github.com/dyphn1/Harness-everything/issues/276)) ([3d01cd7](https://github.com/dyphn1/Harness-everything/commit/3d01cd7633261851529b214dbc01664b2a18a915))
* **find-skills:** retain authority boundary in skill contract ([#276](https://github.com/dyphn1/Harness-everything/issues/276)) ([2112e3a](https://github.com/dyphn1/Harness-everything/commit/2112e3a04eb3c90786aa3316d2735d24435fc9f0))

## [0.30.6](https://github.com/dyphn1/Harness-everything/compare/v0.30.5...v0.30.6) (2026-10-06)

### Bug Fixes

* **fable-mode:** align Claude nested skill contract ([aadfe34](https://github.com/dyphn1/Harness-everything/commit/aadfe349e6f9a6ce9623f9b408ad8c6d9958208e))
* **fable-mode:** compress guardrail reference contract ([302efcd](https://github.com/dyphn1/Harness-everything/commit/302efcd0433c75be10619dbad7aa2b925b57400f))
* **fable-mode:** preserve unknown audit states and raw aliases ([2716be9](https://github.com/dyphn1/Harness-everything/commit/2716be9feb3e6b986c0f5da884ed4a686b95791b))
* **fable-mode:** remove residual model-gated routing ([32fee42](https://github.com/dyphn1/Harness-everything/commit/32fee423e9af7416172bf146cb876f72d61e331e))
* **fable-mode:** stay within skill token budget ([d934d36](https://github.com/dyphn1/Harness-everything/commit/d934d36cef17d5e0b30dfffd888cdab5d7c9a747))
* **fable:** accept curly-quoted lookups and restore execution deep dive ([08517e4](https://github.com/dyphn1/Harness-everything/commit/08517e4469bab46042358df136446e2495144a7f)), closes [#290](https://github.com/dyphn1/Harness-everything/issues/290)
* **fable:** dispatch profile lookups before loading stage references ([58ce883](https://github.com/dyphn1/Harness-everything/commit/58ce8834d3fa0ab288f9106f26758d4945ca49b6)), closes [#290](https://github.com/dyphn1/Harness-everything/issues/290)
* **router:** preserve Fable profile alias across normalization ([50e84da](https://github.com/dyphn1/Harness-everything/commit/50e84da3f14216800e4c757996663debfb7a8f7a))
* **router:** scope fable lookup negations to their own list ([032b52b](https://github.com/dyphn1/Harness-everything/commit/032b52bba809237c4b891e44fc7ee7b082262ddb)), closes [#290](https://github.com/dyphn1/Harness-everything/issues/290)
* **router:** select bounded Fable profile lookups before staged topology ([0d6fdac](https://github.com/dyphn1/Harness-everything/commit/0d6fdac675a9225f9425fcb699444992032371a3)), closes [#290](https://github.com/dyphn1/Harness-everything/issues/290)

### Fixed

- Select a bounded Fable profile lookup before loading staged workflow references; preserve execution topology and required obligations (#290).

- Validate entire Fable lookup clauses so same-clause execution keeps its obligations, while canonical JSON field lists remain bounded lookups (#294).

- Scope lookup negations to their own noun list so an un-negated action after a negation keeps execution routing (#294).

## [0.30.5](https://github.com/dyphn1/Harness-everything/compare/v0.30.4...v0.30.5) (2026-10-06)

### Bug Fixes

* align Windows PowerShell quick-start contract ([f780f77](https://github.com/dyphn1/Harness-everything/commit/f780f777559d14f9bcf929793d954ddcaf2c6cf7))
* enforce Windows-safe shell contract ([a373a16](https://github.com/dyphn1/Harness-everything/commit/a373a16f5bdd3659e290715c971f530e66ffe2c1))
* fit Harness routing contract within budget ([6fa9065](https://github.com/dyphn1/Harness-everything/commit/6fa90657611bcbc85f669e864a3245b469e99d23))
* keep host-shell invariant within skill budget ([1381dc9](https://github.com/dyphn1/Harness-everything/commit/1381dc9877a0facccbea8f31a3047055eabaf5b2))
* preserve semantic contract phrases within Waza budget ([ab29217](https://github.com/dyphn1/Harness-everything/commit/ab292175cc691c6bd01d1e0da219a15c6779f7be))
* preserve skill metadata while restoring token budget ([189660a](https://github.com/dyphn1/Harness-everything/commit/189660ad6283ecad84d8a07232515fd80da6691c))
* restore Harness skill token budget ([80b1eee](https://github.com/dyphn1/Harness-everything/commit/80b1eeeceb681d9551bfbe4d3c881ae2c3e5747f))
* restore required skill sections within Waza budget ([acbb314](https://github.com/dyphn1/Harness-everything/commit/acbb314ec4e7769c2a2c253918ac67e1158052fe))
* show Windows-safe npx entry point ([d208b77](https://github.com/dyphn1/Harness-everything/commit/d208b7735912b7282dc158068b3e5c17a5c62e0d))
* sync packaged Windows shell contract ([201eb5a](https://github.com/dyphn1/Harness-everything/commit/201eb5a53cbea4e696db633f857b6c30c15f1855))

## [0.30.4](https://github.com/dyphn1/Harness-everything/compare/v0.30.3...v0.30.4) (2026-10-01)

### Bug Fixes

* **plugin:** sync skill-creator A/B contract ([2eeea6e](https://github.com/dyphn1/Harness-everything/commit/2eeea6ec3845c5affcbd38f8c44c8120155818c2))
* **plugin:** sync to-spec design audit contract ([4a298e6](https://github.com/dyphn1/Harness-everything/commit/4a298e64477078e8c435ab90d1968d36f91bc648))
* **plugin:** sync to-spec workspace contract ([591c50f](https://github.com/dyphn1/Harness-everything/commit/591c50f6a99819f51202e0fbebc0bdb3511746e0))
* **skill-creator:** define executor-agnostic A/B lanes ([7294807](https://github.com/dyphn1/Harness-everything/commit/7294807da0c0c96f7baa148eb05913b476e192fa))
* **skill-creator:** keep A/B invariant within token budget ([0e249ab](https://github.com/dyphn1/Harness-everything/commit/0e249ab2205daba3f11ad8aa7886e27821d63edb))
* **skill-creator:** keep A/B invariant within token budget ([d0c7cba](https://github.com/dyphn1/Harness-everything/commit/d0c7cba2c9d2123a3a9c192d022dae3a70740efc))
* **skill-creator:** keep topology router-owned in authoring guide ([842241d](https://github.com/dyphn1/Harness-everything/commit/842241dfadc98ed5983d744c9d615cf8e93b5e5e))
* **skill-creator:** keep topology router-owned in authoring guide ([97ec713](https://github.com/dyphn1/Harness-everything/commit/97ec713580958629df11923be0acf25f4eaf92d2))
* **skill-creator:** remove stale workspace spawner guidance ([37fbb99](https://github.com/dyphn1/Harness-everything/commit/37fbb99b992881fe4c93126c0198697e2d825240))
* **skill-creator:** remove stale workspace spawner guidance ([14f0614](https://github.com/dyphn1/Harness-everything/commit/14f0614843d79fc1067384b1b5ffa3f22caf1b6b))
* **to-spec:** define design audit outcome instead of executor ([ffe8e6e](https://github.com/dyphn1/Harness-everything/commit/ffe8e6e414edbb50412d48fd07cfe187b97cdc6f))
* **to-spec:** keep audit invariant within token budget ([c29757a](https://github.com/dyphn1/Harness-everything/commit/c29757af92dc560a6fb15f16252ca931d4abc5cc))
* **to-spec:** keep audit invariant within token budget ([5ab9667](https://github.com/dyphn1/Harness-everything/commit/5ab966710ca32e776a9cd9d8c608b92e2558898c))
* **to-spec:** stop treating workspace as subagent executor ([32b797c](https://github.com/dyphn1/Harness-everything/commit/32b797c9fd9028ca26b8bb61f101bace23a5cd18))

## [0.30.3](https://github.com/dyphn1/Harness-everything/compare/v0.30.2...v0.30.3) (2026-10-01)

### Bug Fixes

* **router:** preserve structured A/B macro routing ([7184ec5](https://github.com/dyphn1/Harness-everything/commit/7184ec5742d12bca8abc3ce938ee9b1c3720da67))
* **router:** report actual Tier 3 trigger rationale ([d361704](https://github.com/dyphn1/Harness-everything/commit/d361704a4bfdf6c42c93c7f7a9e6c1bad2c34ff7))
* **router:** stop treating audit verbs as macro scope ([9e79e3b](https://github.com/dyphn1/Harness-everything/commit/9e79e3be00b446dba8082d06360c3c7ea0dcf2ae))
* **rule-of-3:** align architecture failure threshold ([bc807a2](https://github.com/dyphn1/Harness-everything/commit/bc807a21466f299147378aec7f37ea7b3c56c42b))

## [0.30.2](https://github.com/dyphn1/Harness-everything/compare/v0.30.1...v0.30.2) (2026-10-01)

### Bug Fixes

* **prompts:** remove stale and duplicate guidance ([e8c326b](https://github.com/dyphn1/Harness-everything/commit/e8c326b687e6bac3e8fa3531376ea66371445406))

## [0.30.1](https://github.com/dyphn1/Harness-everything/compare/v0.30.0...v0.30.1) (2026-10-01)

### Bug Fixes

* **fable:** keep minor warnings reporting-only ([28d01e6](https://github.com/dyphn1/Harness-everything/commit/28d01e62acd223ca7506fe721204f29dc94518b8))
* **fable:** restore guardrail markdown spacing ([7daff05](https://github.com/dyphn1/Harness-everything/commit/7daff054ba39b9e28ddcc4a3a2441b0f6f448d22))

## [0.30.0](https://github.com/dyphn1/Harness-everything/compare/v0.29.0...v0.30.0) (2026-09-28)

### Features

* **router:** add the edit intent and secondary intents to the intent stage ([1ba245d](https://github.com/dyphn1/Harness-everything/commit/1ba245dc7472ddf0c54a149283eac3fa6fea2112))
* **router:** add the system one intent catalog to the evaluator, assembler and labeler ([fd1846d](https://github.com/dyphn1/Harness-everything/commit/fd1846d89f203e97908ed9a23044a3c1b00fdb17))
* **router:** escalate low-scoring system one intent labels to a second model ([a9c1360](https://github.com/dyphn1/Harness-everything/commit/a9c13609297313a694c853d9d204862cce76cee1))
* **router:** grade accepted intent predictions in the evaluator ([9c22fea](https://github.com/dyphn1/Harness-everything/commit/9c22feace3af5384e9da3affcc580b86340256a1))
* **router:** grade intent agreement and label secondary intents ([18011c3](https://github.com/dyphn1/Harness-everything/commit/18011c396cb635785f2d2930d944df5819ca84b6))
* **router:** label and train system one intents as relevance scores ([e8f1386](https://github.com/dyphn1/Harness-everything/commit/e8f1386b31a3b99551e32d5fb5f29e5bf389d95b))
* **router:** require tie-free system one intent scores in 0.05 steps ([5d201c0](https://github.com/dyphn1/Harness-everything/commit/5d201c0ac54fbbfb9f95c9a63f70832b824750c9))
* **router:** scale intent scores to the top and escalate lagging margins ([bbedfac](https://github.com/dyphn1/Harness-everything/commit/bbedfac38837a091f74971dc7f99c2b23f7892d5))
* **router:** train and calibrate the intent stage ([c5e6a5f](https://github.com/dyphn1/Harness-everything/commit/c5e6a5f8dfa59f46234dbdf7a977fd9d9a9e65d8))
* **system-one:** add laya provider bridge and holdout evidence ([9f6a4ed](https://github.com/dyphn1/Harness-everything/commit/9f6a4ed3dc95014fb61d1b5ffb69af6c08deb2a2))
* **system-one:** add laya soft-target exporter for phase 3 ([3672d12](https://github.com/dyphn1/Harness-everything/commit/3672d12adc9fb99c545013acc37a2623e52de7d9))
* **system-one:** add laya zero-shot dense labeler and calibration for [#255](https://github.com/dyphn1/Harness-everything/issues/255) ([3759757](https://github.com/dyphn1/Harness-everything/commit/3759757ea1ecb454d6c168672afe61acadb244c1))
* **system-one:** add per-intent bernoulli evaluation ([cba5c79](https://github.com/dyphn1/Harness-everything/commit/cba5c79b086279fe7c712ab9a88bf18864356fc4))
* **system-one:** add relevance-native decisions beside single-winner ([bb5f3b8](https://github.com/dyphn1/Harness-everything/commit/bb5f3b84fe3e788b9d0b0ed0dfd95e11a096b36e))
* **system-one:** add single-device laya trainer for phase 3 ([8e45769](https://github.com/dyphn1/Harness-everything/commit/8e4576921cb45f32aea62d174707ee371d63564d))
* **system-one:** collect turn observations for tier, workflow and skills ([29830a1](https://github.com/dyphn1/Harness-everything/commit/29830a127c40a9fc1b1ff356f9aa3a55f9ab6d24)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)
* **system-one:** oversample and loss weights for weak intents ([3612acb](https://github.com/dyphn1/Harness-everything/commit/3612acbcec58e6f31be8d35031287d56cd256fe5))
* **system-one:** relevance gates, raw bridge, adapter transport ([85a3c34](https://github.com/dyphn1/Harness-everything/commit/85a3c345a19259105c49124bec7cd41168eeb526))
* **system-one:** versioned laya questions and v2 contrast test ([4fc24e8](https://github.com/dyphn1/Harness-everything/commit/4fc24e83bf8389d3e40af4981157778b812772f3))

### Bug Fixes

* **router:** guard collected prompts against the intent holdout too ([6b880e0](https://github.com/dyphn1/Harness-everything/commit/6b880e04e0875038e3b927410cf25990ce4ce519))
* **system-one:** codex router context as json, tolerate label slips ([9d7b1d6](https://github.com/dyphn1/Harness-everything/commit/9d7b1d64de44b56b6e914f3e6ac2abfed9319a49))
* **system-one:** current-turn labels, lossless tool events, retention on read ([6a75f0c](https://github.com/dyphn1/Harness-everything/commit/6a75f0cccbb3ae442d901c4b5873601d920fd03d))
* **system-one:** finishing an old turn never renews its text ([cedd742](https://github.com/dyphn1/Harness-everything/commit/cedd7422961fc32e384b324796ece4b4d1809c3e))
* **system-one:** isolate calibration from oversampled prompts ([91dd93e](https://github.com/dyphn1/Harness-everything/commit/91dd93e60e2cc8372cad4a609c95fbdaed3b23ae))
* **system-one:** oversample only selected intent items ([7b59c43](https://github.com/dyphn1/Harness-everything/commit/7b59c43a4cfdc9fb5cb1b68049de24c51c26f2a0))
* **system-one:** print the label contract last, for every turn ([3f63958](https://github.com/dyphn1/Harness-everything/commit/3f63958c8d6b752a9b9cc9f10e50ed00b6c7fb44))
* **system-one:** tier label from the agent's judgement, not a file count ([fb3d483](https://github.com/dyphn1/Harness-everything/commit/fb3d48334f7d2809d4cc8300c6b7e131f845c79e)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)

## [0.29.0](https://github.com/dyphn1/Harness-everything/compare/v0.28.0...v0.29.0) (2026-09-28)

### Features

* **router:** advisory 85% system one gate and class-balanced training ([15fbfbe](https://github.com/dyphn1/Harness-everything/commit/15fbfbe9b2789a8f148e088629373ac7902e9328)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)
* **router:** label system one prompts with stateless codex calls ([1791fa3](https://github.com/dyphn1/Harness-everything/commit/1791fa35a2de5706d6c7b35b1ac5ec11399d892f)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)
* **router:** score system one tiers in process with an ngram model ([a424e71](https://github.com/dyphn1/Harness-everything/commit/a424e71868121bd7f19a27f5ab560ad3d52d5617)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)

### Bug Fixes

* **router:** evaluate the ngram transport by its own latency and provenance ([ad85111](https://github.com/dyphn1/Harness-everything/commit/ad85111a4631d648269066accb1b517de5002b1c)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)

## [0.28.0](https://github.com/dyphn1/Harness-everything/compare/v0.27.0...v0.28.0) (2026-09-27)

### Features

* **behavioral-evals:** bind paired evidence to setup script ([488e03a](https://github.com/dyphn1/Harness-everything/commit/488e03ac0a019c072e732be0262a3b8b49de1ea7))
* **behavioral-evals:** retain fixture setup content hash ([fc6670a](https://github.com/dyphn1/Harness-everything/commit/fc6670ae6257dad5706a3f94be479de91b270f02))
* **behavioral-evals:** run validated fixture setup before model sessions ([177b698](https://github.com/dyphn1/Harness-everything/commit/177b698ab606781d7d8f6d126949c22be986b7c7))

### Bug Fixes

* **behavioral-evals:** fail runs on fixture setup errors ([49259ff](https://github.com/dyphn1/Harness-everything/commit/49259ff6aa4fefa4f4b70e03af7beded53e84295))
* **behavioral-evals:** keep informational label in plugin runner output ([32b9556](https://github.com/dyphn1/Harness-everything/commit/32b95566ba406ebc3b6792a817d12eeaff89867f))
* **behavioral-evals:** make worktree fixture reproducible ([4c1b627](https://github.com/dyphn1/Harness-everything/commit/4c1b6276a1f87840b11a07c2cdca324e9743fadd))
* **behavioral-evals:** prepare fixtures before every model entrypoint ([a8be8be](https://github.com/dyphn1/Harness-everything/commit/a8be8be0268b9e351840a35d7ac85952e77888d5))
* **skills:** parse clean submodule reachability status ([e720af1](https://github.com/dyphn1/Harness-everything/commit/e720af12e90981df018b9c32a4749d69f743f3e7))
* **stack:** sync PR 279 mechanism-34-worktree-submodule-reachability.test.js ([a94f904](https://github.com/dyphn1/Harness-everything/commit/a94f90480b37f7e59098f7bf624b347d1e5c41fc))
* **stack:** sync PR 279 submodule-reachability.js ([4d38ae0](https://github.com/dyphn1/Harness-everything/commit/4d38ae0f253e07e6cd48073c61d72ba8fc27d84c))
* **stack:** sync PR 279 submodule-reachability.js ([7b85d6d](https://github.com/dyphn1/Harness-everything/commit/7b85d6d329e1190f8f8649bdb2a2c289fc61428b))
* **stack:** sync PR 279 SUBMODULES.md ([0b1667f](https://github.com/dyphn1/Harness-everything/commit/0b1667fa71edc6995e7dfd3199a35b0f95c595be))
* **stack:** sync PR 279 SUBMODULES.md ([9540ce5](https://github.com/dyphn1/Harness-everything/commit/9540ce5adc2c8b15cb3937a9dc8a6d8b4e556344))

## [0.27.0](https://github.com/dyphn1/Harness-everything/compare/v0.26.0...v0.27.0) (2026-09-27)

### Features

* **skills:** restore deterministic submodule reachability check ([0dd06e0](https://github.com/dyphn1/Harness-everything/commit/0dd06e0bd6aa38e04b3e8c11892d8d006c440821))

### Bug Fixes

* **plugin:** sync nested submodule reachability ([94dbe4c](https://github.com/dyphn1/Harness-everything/commit/94dbe4c94ed2278fcb5cb6faf0f252ef5b282323))
* **skills:** land submodule reachability gate on main ([1b6de2b](https://github.com/dyphn1/Harness-everything/commit/1b6de2b5fd0cc6ae1b99530ef00c24f12efefb55))
* **skills:** require exact primary submodule repo for reachability ([c3f0f76](https://github.com/dyphn1/Harness-everything/commit/c3f0f76e1a127837b1faa2f5bebe06c01da1e8e4))
* **skills:** resolve nested submodule object stores ([aa6440b](https://github.com/dyphn1/Harness-everything/commit/aa6440b625b223948d6e69cbf9775fe45b861c50))
* **skills:** verify staged and committed submodule references ([6678496](https://github.com/dyphn1/Harness-everything/commit/6678496acadea25465ff3283b97bc31e4d17d455))

## [0.26.0](https://github.com/dyphn1/Harness-everything/compare/v0.25.1...v0.26.0) (2026-09-24)

### Features

* **verify:** add shared verification contract model ([8e9548c](https://github.com/dyphn1/Harness-everything/commit/8e9548c278c4c13d4d29a07093a0d1dec67b7a76))
* **verify:** add structured multi-root verification gate ([e616978](https://github.com/dyphn1/Harness-everything/commit/e616978a2ae81dda9123f189b4639c6c6c9f97ed))

### Bug Fixes

* **verify:** align hook verification command recognition ([943659a](https://github.com/dyphn1/Harness-everything/commit/943659aa0639316beea7f90327c32b393d441931))
* **verify:** keep hook evidence fail closed ([ff19098](https://github.com/dyphn1/Harness-everything/commit/ff190980e2452b297624ae06be60a29bcfc74fb5))
* **verify:** preserve legacy evidence without broad word matching ([aa4ac71](https://github.com/dyphn1/Harness-everything/commit/aa4ac715b85321f29cd744c02221130e659de318))
* **verify:** record project-aware verification evidence ([cab04fc](https://github.com/dyphn1/Harness-everything/commit/cab04fce9691938dcf17da88591e4063a94b5339))
* **verify:** Require runnable commit hooks ([735790e](https://github.com/dyphn1/Harness-everything/commit/735790ea0fc39603f0e68f160f9bd20f49636095))
* **verify:** route shell evidence through shared classifier ([e205319](https://github.com/dyphn1/Harness-everything/commit/e205319011fb8cfef4e43310e550b2725d41bacb))
* **verify:** sync fail-closed verification classifier ([cfe1eb2](https://github.com/dyphn1/Harness-everything/commit/cfe1eb221686edac554f545637925e7c37002057))

* **verify:** discover and execute project verification contracts across npm and non-npm repositories, with multi-root structured evidence and aligned hook recognition (#242)

## [0.25.1](https://github.com/dyphn1/Harness-everything/compare/v0.25.0...v0.25.1) (2026-09-24)

### Bug Fixes

* **skills:** document worktree submodule reachability ([024185a](https://github.com/dyphn1/Harness-everything/commit/024185ab29363968bbe30d648cf2ef902751e9b9))
* **skills:** keep worktree contract within token budget ([c41903d](https://github.com/dyphn1/Harness-everything/commit/c41903d2c37e3af127b84b0ba9c5a82cd4fab3ee))
* **skills:** preserve isolation contract wording ([b14ea2a](https://github.com/dyphn1/Harness-everything/commit/b14ea2a6e6417f4103f16e5d2cf04e6fc994e583))
* **skills:** require submodule reachability reference ([5c61c2b](https://github.com/dyphn1/Harness-everything/commit/5c61c2bbae0f2e29818579bd2ebcd7d45a76c1b0))
* **skills:** sync compact worktree contract ([cd4e3a8](https://github.com/dyphn1/Harness-everything/commit/cd4e3a8db276083ac11346031f626058cd02bed3))
* **skills:** sync isolation contract wording ([7f59b1c](https://github.com/dyphn1/Harness-everything/commit/7f59b1c4e66d00ec84c225ad161e503a443ad1cd))
* **skills:** sync worktree submodule reference ([b3fdf5d](https://github.com/dyphn1/Harness-everything/commit/b3fdf5dff8b2c22ff02cc39510d23dc60c2489ae))
* **skills:** sync worktree submodule skill ([08dffec](https://github.com/dyphn1/Harness-everything/commit/08dffec0aa69602b61a1a90b6d10cbf97cea0dcb))

## [0.25.0](https://github.com/dyphn1/Harness-everything/compare/v0.24.0...v0.25.0) (2026-09-23)

### Features

* **router:** bound system one labeling runs with --max-batches ([e69b596](https://github.com/dyphn1/Harness-everything/commit/e69b5962888ad9e53ca189f36e67ccf6ada03290)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)

### Bug Fixes

* **router:** drop agent-authored prompts from system one training data ([8a2f959](https://github.com/dyphn1/Harness-everything/commit/8a2f959bb2ffd56c64d7e9eb2342b1178cd559dd)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)

## [0.24.0](https://github.com/dyphn1/Harness-everything/compare/v0.23.0...v0.24.0) (2026-09-23)

### Features

* **router:** apply calibrated system one acceptance thresholds ([61841a2](https://github.com/dyphn1/Harness-everything/commit/61841a28afc0c8ba0163625b28974962f0cf78f7)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)
* **router:** collect local owner prompts for system one training ([c84d543](https://github.com/dyphn1/Harness-everything/commit/c84d5433e2d152fd57618b24691c75a50e1fc3c8)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)
* **router:** label system one training prompts with a checked llm ([5056a9a](https://github.com/dyphn1/Harness-everything/commit/5056a9a7abc2820dc6b9eedf8266bd39082afd8f)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)
* **router:** train and calibrate the system one tier scorer ([cc26296](https://github.com/dyphn1/Harness-everything/commit/cc26296cd128cc75a74a5fbe2d3c8637068781b1)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)

### Bug Fixes

* **router:** record why system one labeling batches fail ([c6dd6f6](https://github.com/dyphn1/Harness-everything/commit/c6dd6f61b19020a95ccf0fbef30ac9d5113a69f4)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)

## [0.23.0](https://github.com/dyphn1/Harness-everything/compare/v0.22.1...v0.23.0) (2026-09-23)

### Features

* **router:** assemble the system one holdout from human review ([c877e9f](https://github.com/dyphn1/Harness-everything/commit/c877e9f5248ea413ce8252f98f672376c83ef534)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)

## [0.22.1](https://github.com/dyphn1/Harness-everything/compare/v0.22.0...v0.22.1) (2026-09-23)

### Performance Improvements

* **router:** pre-score system one asynchronously in the hook entry ([fcf2de2](https://github.com/dyphn1/Harness-everything/commit/fcf2de2a843d106636c10a318d0832c2b57d64f6)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)

## [0.22.0](https://github.com/dyphn1/Harness-everything/compare/v0.21.0...v0.22.0) (2026-09-23)

### Features

* **router:** add resident system one provider ([eee8cb7](https://github.com/dyphn1/Harness-everything/commit/eee8cb763d2ed65722a2578c83700b02bdc3e668)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)

### Bug Fixes

* **distribution:** keep python bytecode out of every package ([58135ae](https://github.com/dyphn1/Harness-everything/commit/58135aef92089d731eb44d55efb0ae77ea4d64dd)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)
* **router:** harden resident system one server from adversarial review ([ee5ab0f](https://github.com/dyphn1/Harness-everything/commit/ee5ab0fec9f03808f12a88e66b769b210803baa2)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)
* **router:** replace the whole windows dacl for resident state ([e59af73](https://github.com/dyphn1/Harness-everything/commit/e59af735de1337b3bcb10cbca05500ab6b03b64c)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)

## [0.21.0](https://github.com/dyphn1/Harness-everything/compare/v0.20.7...v0.21.0) (2026-09-23)

### Features

* **router:** add opt-in system one installer with real cpu evidence ([87eae6c](https://github.com/dyphn1/Harness-everything/commit/87eae6c5ce6c217ab4c3baf5786e8fd14ec1e8ad)), closes [#233](https://github.com/dyphn1/Harness-everything/issues/233)
* **router:** add optional local CUA-S1 scoring adapter ([5bb2840](https://github.com/dyphn1/Harness-everything/commit/5bb2840dd1cf6ac27b9ed540e00b70246905d277))
* **router:** add paired System One evaluation and rollout gates ([6b0ee09](https://github.com/dyphn1/Harness-everything/commit/6b0ee0953acf2b5b36c67c82f9221fd30d3b3223))
* **router:** define bounded System One scoring contract ([b00923b](https://github.com/dyphn1/Harness-everything/commit/b00923b7fa51594d97334911e631d75c83f882af))
* **router:** integrate opt-in System One tier scoring ([f5bd079](https://github.com/dyphn1/Harness-everything/commit/f5bd07985aa90bf2b5245c8eceaa3666538e192e))

### Bug Fixes

* **router:** enforce system one structural floor and full evaluation evidence ([5949467](https://github.com/dyphn1/Harness-everything/commit/5949467aa2d9c4cee8beeabe721b53ab82516220)), closes [#234](https://github.com/dyphn1/Harness-everything/issues/234) [#233](https://github.com/dyphn1/Harness-everything/issues/233)

## [0.20.7](https://github.com/dyphn1/Harness-everything/compare/v0.20.6...v0.20.7) (2026-09-22)

### Bug Fixes

* **distribution:** emit per-host progress so plugin-sync does not look hung ([d746871](https://github.com/dyphn1/Harness-everything/commit/d746871b7a39c10decc841e9982b27982271df1e)), closes [#238](https://github.com/dyphn1/Harness-everything/issues/238)

## [0.20.6](https://github.com/dyphn1/Harness-everything/compare/v0.20.5...v0.20.6) (2026-09-22)

### Bug Fixes

* **distribution:** match resolve-on-path test extension casing to fixture files ([07f0e5a](https://github.com/dyphn1/Harness-everything/commit/07f0e5a815e779f5596d5c79d448b9ab383ee361))
* **distribution:** resolve codex/claude on windows in path order, not exe preference ([048c5e4](https://github.com/dyphn1/Harness-everything/commit/048c5e40e0d4727700234c49e509fc6edfac4f01)), closes [#236](https://github.com/dyphn1/Harness-everything/issues/236)

## [0.20.5](https://github.com/dyphn1/Harness-everything/compare/v0.20.4...v0.20.5) (2026-09-22)

### Bug Fixes

* **distribution:** support codex clis without --json or plugin install ([d6a48a6](https://github.com/dyphn1/Harness-everything/commit/d6a48a6763bb564eb7df14334579003823242af7)), closes [#221](https://github.com/dyphn1/Harness-everything/issues/221)

## [0.20.4](https://github.com/dyphn1/Harness-everything/compare/v0.20.3...v0.20.4) (2026-09-22)

### Bug Fixes

* **release:** publish sbom release artifacts ([83eeb96](https://github.com/dyphn1/Harness-everything/commit/83eeb96c1746ccbffcdcba478ba6b54c522887a0)), closes [#222](https://github.com/dyphn1/Harness-everything/issues/222)

## [0.20.3](https://github.com/dyphn1/Harness-everything/compare/v0.20.2...v0.20.3) (2026-09-22)

### Bug Fixes

* **distribution:** support windows cli shims ([f634e6d](https://github.com/dyphn1/Harness-everything/commit/f634e6d84fd8d0751604efa1d9b8acd5e7d90b8b)), closes [#221](https://github.com/dyphn1/Harness-everything/issues/221)

## [0.20.2](https://github.com/dyphn1/Harness-everything/compare/v0.20.1...v0.20.2) (2026-09-22)

### Bug Fixes

* **distribution:** handle legacy claude flags ([2e09915](https://github.com/dyphn1/Harness-everything/commit/2e09915cff6c7cbf7cd10b08587df18264403a01)), closes [#221](https://github.com/dyphn1/Harness-everything/issues/221)

## [0.20.1](https://github.com/dyphn1/Harness-everything/compare/v0.20.0...v0.20.1) (2026-09-22)

### Bug Fixes

* **distribution:** support older claude plugin clis ([e00e665](https://github.com/dyphn1/Harness-everything/commit/e00e665eeebf6d1f6fc0469eed435ec0562bc226)), closes [#221](https://github.com/dyphn1/Harness-everything/issues/221)

## [0.20.0](https://github.com/dyphn1/Harness-everything/compare/v0.19.1...v0.20.0) (2026-09-21)

### Features

* **release:** adopt cyclonedx 1.7 sbom ([39304e4](https://github.com/dyphn1/Harness-everything/commit/39304e4bfe8f94e969c72624301238c5f183a995))
* **release:** generate and publish CycloneDX SBOM with npm ([6d8ddd0](https://github.com/dyphn1/Harness-everything/commit/6d8ddd008b5cb1e893cbdad915be8fe063e85b84))

## [0.19.1](https://github.com/dyphn1/Harness-everything/compare/v0.19.0...v0.19.1) (2026-09-21)

## [0.19.0](https://github.com/dyphn1/Harness-everything/compare/v0.18.1...v0.19.0) (2026-09-21)

### Features

* **distribution:** add cross-platform plugin install/update command ([0566bf3](https://github.com/dyphn1/Harness-everything/commit/0566bf347feab785af829e0f257fa22899f5c259))

## [0.18.1](https://github.com/dyphn1/Harness-everything/compare/v0.18.0...v0.18.1) (2026-09-21)

### Bug Fixes

* **status:** keep presentation contract compact ([942c2a3](https://github.com/dyphn1/Harness-everything/commit/942c2a30a4281d6f07e83bca91977991e53d04ea))
* **status:** restore readable visual hierarchy ([63223b2](https://github.com/dyphn1/Harness-everything/commit/63223b2eac86926b154b5a90072216fd9e761342))

## [0.18.0](https://github.com/dyphn1/Harness-everything/compare/v0.17.0...v0.18.0) (2026-09-21)

### Features

* **status:** require visible Harness progress updates ([508a14f](https://github.com/dyphn1/Harness-everything/commit/508a14ff1937fc1023738859306eef78f6ceb3e2))

### Bug Fixes

* **eval:** use supported status pressure category ([b5bbd24](https://github.com/dyphn1/Harness-everything/commit/b5bbd24d134a135fdcb68ff1c579c8ee432d201b))
* **status:** keep Harness skill within token budget ([2c25fb6](https://github.com/dyphn1/Harness-everything/commit/2c25fb6f7db649269eebf49316c15b70659af8b5))

## [0.17.0](https://github.com/dyphn1/Harness-everything/compare/v0.16.6...v0.17.0) (2026-09-21)

### Features

* **router:** expose obligation resolution contract ([767f8ef](https://github.com/dyphn1/Harness-everything/commit/767f8ef20b97fe8da2dcbe11a49f00fd03d0976b))
* **router:** retain task shape for post-decomposition composition ([cff0e48](https://github.com/dyphn1/Harness-everything/commit/cff0e489cdb5cd8a80b48370ab9905e508eac4e7))
* **router:** surface requirements-first planning ([3ad82ae](https://github.com/dyphn1/Harness-everything/commit/3ad82aedbae7943b66cf686b05a685d247f8c0b0))
* **workflow:** add non-Fable obligation contract ([d31bb0e](https://github.com/dyphn1/Harness-everything/commit/d31bb0e3b997a597692ae0af8741d5963bddc3aa))
* **workflow:** add planning transition ([5f5855b](https://github.com/dyphn1/Harness-everything/commit/5f5855bb2219efcc6a0964319324e7d8215a775d))
* **workflow:** confirm recomposed post-decomposition plan ([a5b2698](https://github.com/dyphn1/Harness-everything/commit/a5b26989da664c8f9e4c276210ba23fc67e2aeda))
* **workflow:** decompose intent before start ([d1aba6d](https://github.com/dyphn1/Harness-everything/commit/d1aba6d01a2e3e260fc79b996b7e754fa3cd53e8))
* **workflow:** expose obligation controller command ([4235144](https://github.com/dyphn1/Harness-everything/commit/42351443f315c130b302e120f382929f84cf5896))
* **workflow:** keep unresolved obligations visible ([926dc2b](https://github.com/dyphn1/Harness-everything/commit/926dc2bb900b5891a3f217989216eeb5fc1917fd))
* **workflow:** materialize and resolve obligations ([3cc25ad](https://github.com/dyphn1/Harness-everything/commit/3cc25ad18fa6325a6fd93b69749a7dadb605e099))
* **workflow:** recompose topology after requirement decomposition ([bbb3ed7](https://github.com/dyphn1/Harness-everything/commit/bbb3ed7ca6bf9cfd24b8089428db0eb6b6cd52c0))
* **workflow:** report unresolved planning obligations ([0c088d7](https://github.com/dyphn1/Harness-everything/commit/0c088d7cc7bf2c75631bf9b9b56dcd8b5851600a))

### Bug Fixes

* **workflow:** keep composition pre-execution ([a22e1de](https://github.com/dyphn1/Harness-everything/commit/a22e1de876bcc6a1bc36a6c679c2dcbcac1ce672))
* **workflow:** keep recomposed pending execution unresolved ([f29672a](https://github.com/dyphn1/Harness-everything/commit/f29672a55d2b764a8e0dd909cd700af851bda415))
* **workflow:** preserve decomposition before replan ([8400383](https://github.com/dyphn1/Harness-everything/commit/840038349cb11636152f68be560961f75a9859f2))

## [0.16.6](https://github.com/dyphn1/Harness-everything/compare/v0.16.5...v0.16.6) (2026-09-21)

### Bug Fixes

* **environment-detection:** keep discovery read-only ([#214](https://github.com/dyphn1/Harness-everything/issues/214)) ([f6fa7ec](https://github.com/dyphn1/Harness-everything/commit/f6fa7ec57fb95072dce1177ee4e93718b77b21ef))

## [0.16.5](https://github.com/dyphn1/Harness-everything/compare/v0.16.4...v0.16.5) (2026-09-21)

### Bug Fixes

* **codex:** make packaged helper runtime self-contained ([96cba55](https://github.com/dyphn1/Harness-everything/commit/96cba55b2347251c90306a727825377ba26465c2))

## [0.16.4](https://github.com/dyphn1/Harness-everything/compare/v0.16.3...v0.16.4) (2026-09-20)

### Bug Fixes

* **repo:** close issues 205-207 ([423ff63](https://github.com/dyphn1/Harness-everything/commit/423ff638f08cdaa14d4ab0856bfe2d2bc6b050db)), closes [#205](https://github.com/dyphn1/Harness-everything/issues/205) [#206](https://github.com/dyphn1/Harness-everything/issues/206) [#205](https://github.com/dyphn1/Harness-everything/issues/205) [#206](https://github.com/dyphn1/Harness-everything/issues/206) [#207](https://github.com/dyphn1/Harness-everything/issues/207)

## [0.16.3](https://github.com/dyphn1/Harness-everything/compare/v0.16.2...v0.16.3) (2026-09-20)

### Bug Fixes

* **docker:** Verify current re-trip contract in docker-verify.sh ([#200](https://github.com/dyphn1/Harness-everything/issues/200)) ([610ce32](https://github.com/dyphn1/Harness-everything/commit/610ce32733a74dd4a16f68d171346ea8b10f8d62)), closes [#190](https://github.com/dyphn1/Harness-everything/issues/190) [#42](https://github.com/dyphn1/Harness-everything/issues/42)

## [0.16.2](https://github.com/dyphn1/Harness-everything/compare/v0.16.1...v0.16.2) (2026-09-20)

### Bug Fixes

* **runtime:** align post-190 advisory contracts ([562f067](https://github.com/dyphn1/Harness-everything/commit/562f067e97319aa7fc2e7145a55a24652c4499c0))

## [0.16.1](https://github.com/dyphn1/Harness-everything/compare/v0.16.0...v0.16.1) (2026-09-20)

### Bug Fixes

* **runtime:** decouple recovery learning from rule reset ([7260e03](https://github.com/dyphn1/Harness-everything/commit/7260e031873eef03b895ffef76c490c8da18201b))
* **runtime:** fail open advisory workflow hooks ([b0f8bec](https://github.com/dyphn1/Harness-everything/commit/b0f8bec15baaf1fa64a960f2a4890fd89fb22653))
* **runtime:** preserve rule-of-3 failure evidence ([ce9fc6c](https://github.com/dyphn1/Harness-everything/commit/ce9fc6c97a231cae4fada49645506db54a56ecc8))

## [0.16.0](https://github.com/dyphn1/Harness-everything/compare/v0.15.0...v0.16.0) (2026-09-20)

### Features

* **codex:** add explicit hooks compatibility installer ([3fb622b](https://github.com/dyphn1/Harness-everything/commit/3fb622b57eef3a9ee5110529bcd2cdc8c81b6a75))
* **codex:** expose explicit hook fallback CLI ([83e4cf1](https://github.com/dyphn1/Harness-everything/commit/83e4cf1eadd77585d4681bb73acbf360efd63509))

### Bug Fixes

* **codex:** contain compatibility runtime paths ([1ffcc0d](https://github.com/dyphn1/Harness-everything/commit/1ffcc0d984e7dbfd2dd987a03b189fb950e83de8))
* **codex:** do not recreate removed hooks config ([ee62a1d](https://github.com/dyphn1/Harness-everything/commit/ee62a1d9f466a2e585e4737576a7289ae12087d5))
* **codex:** fail closed on duplicate compat hooks ([29920d0](https://github.com/dyphn1/Harness-everything/commit/29920d07e76a73c84c35440b60453c3e0b648b29))
* **codex:** harden compatibility hook ownership ([3ff5c14](https://github.com/dyphn1/Harness-everything/commit/3ff5c1456e6c44398ef661763057c93bcfcbb57c))
* **codex:** record only inserted hook ownership ([90e0c9b](https://github.com/dyphn1/Harness-everything/commit/90e0c9bbfd4672955473d33f2e33832f760bf294))

## [0.15.0](https://github.com/dyphn1/Harness-everything/compare/v0.14.0...v0.15.0) (2026-09-20)

### Features

* **contract:** add freshness provenance helpers ([865fc0b](https://github.com/dyphn1/Harness-everything/commit/865fc0bdb111feff865c3a85767fc587aecbd11a))
* **contract:** emit requirement-scoped repair guidance ([cbd33ce](https://github.com/dyphn1/Harness-everything/commit/cbd33ce18fb8575671056bd4b2701bd0138baa96))
* **contract:** reject stale completion reports ([79ea49e](https://github.com/dyphn1/Harness-everything/commit/79ea49e40f110fe062ac714519597e8a23a6ab5b))
* **contract:** sync freshness audit runtime ([c5d0381](https://github.com/dyphn1/Harness-everything/commit/c5d038163b7ff2dc14e11bd4733e140e85e39f55))

### Bug Fixes

* **contract:** harden freshness evidence boundaries ([33ebbda](https://github.com/dyphn1/Harness-everything/commit/33ebbdafb2b63c4ece86ee81c14c4fcc6d33907f))
* **contract:** launch npm probes cross-platform ([9ca5315](https://github.com/dyphn1/Harness-everything/commit/9ca5315cb30e8f03b08fb1f8789a141ea1179af4))
* **contract:** launch npm probes cross-platform ([2cad76e](https://github.com/dyphn1/Harness-everything/commit/2cad76e217af136d934946f05c740d816e051acd))
* **contract:** require complete freshness provenance ([5b6d717](https://github.com/dyphn1/Harness-everything/commit/5b6d717487fce37dcd1d1e8cbe8b037597035103))
* **contract:** require complete freshness provenance ([d94e256](https://github.com/dyphn1/Harness-everything/commit/d94e2562c54d615d223a8572fd4d468e017a5807))

## [0.14.0](https://github.com/dyphn1/Harness-everything/compare/v0.13.0...v0.14.0) (2026-09-20)

### Features

* **contract:** add node npm probe adapter ([02f4044](https://github.com/dyphn1/Harness-everything/commit/02f4044c82a6cb082d4b8e4fe810071afe064c21))
* **contract:** add packaged node probe adapter ([de72904](https://github.com/dyphn1/Harness-everything/commit/de7290434346cdc358ea119845c72ddca3ea0090))
* **contract:** package node probe adapter runtime ([783dc8f](https://github.com/dyphn1/Harness-everything/commit/783dc8f891a3244461f3dfe154542bad15125f15))

### Bug Fixes

* **contract:** close linked-workspace isolation gap ([574ea2f](https://github.com/dyphn1/Harness-everything/commit/574ea2f299ae02aa93785cca7aa5b4a829e9f961))
* **contract:** launch npm probes cross-platform ([b39b2c0](https://github.com/dyphn1/Harness-everything/commit/b39b2c09a223c64d3665d383852a6313fff888fc))
* **contract:** launch npm probes cross-platform ([723bae1](https://github.com/dyphn1/Harness-everything/commit/723bae19ac4a05bfefe44ad0d61bd5dfb8b0ba50))
* **contract:** reject symlink probe escapes ([bf577a5](https://github.com/dyphn1/Harness-everything/commit/bf577a5b58dec2a4779709402146073f0fd0ce29))
* **contract:** reject symlink probe escapes ([5e3c569](https://github.com/dyphn1/Harness-everything/commit/5e3c569b1b7b883490e40fd66a64385f2d24d717))

## [0.13.0](https://github.com/dyphn1/Harness-everything/compare/v0.12.3...v0.13.0) (2026-09-19)

### Features

* **waza:** expose non-link readiness failures ([f9c7d24](https://github.com/dyphn1/Harness-everything/commit/f9c7d242eece2af76fd68a6686eaa9521dcce443))

### Bug Fixes

* **waza:** add Harness reference adapter ([5223690](https://github.com/dyphn1/Harness-everything/commit/52236905be8a3660b89bf43396ea3d7bca984126))
* **waza:** align reference adapter with main ([87b634d](https://github.com/dyphn1/Harness-everything/commit/87b634df1d5d7de57b1c5ca45e8505423764e240))
* **waza:** normalize template and repo-scope links ([25558ca](https://github.com/dyphn1/Harness-everything/commit/25558caaa39b8bafb4a825c1299ff746ffbae91b))
* **waza:** preserve Harness placeholder delimiters ([f697ae8](https://github.com/dyphn1/Harness-everything/commit/f697ae83b6de54718b2e969041adfaa20b5e8efc))
* **waza:** scope checks to canonical skills ([de7b78b](https://github.com/dyphn1/Harness-everything/commit/de7b78b1702b412466337a1ea84ec524cf864e60))

## [0.12.3](https://github.com/dyphn1/Harness-everything/compare/v0.12.2...v0.12.3) (2026-09-19)

### Bug Fixes

* **workflow:** degrade oversized fingerprints conservatively ([ea90f30](https://github.com/dyphn1/Harness-everything/commit/ea90f30a4495e6144017373463c5279fae563252))
* **workflow:** degrade oversized fingerprints conservatively ([a618d22](https://github.com/dyphn1/Harness-everything/commit/a618d2216955ab3594ecb31b45635dea94e9b109))
* **workflow:** settle oversized fingerprint probes conservatively ([aafce50](https://github.com/dyphn1/Harness-everything/commit/aafce508551d6564afc884da17555ed71f989836))
* **workflow:** settle oversized fingerprint probes conservatively ([3092dd6](https://github.com/dyphn1/Harness-everything/commit/3092dd60ed19de97c096f57278c26813f77c3ff7))

### Performance Improvements

* **workflow:** batch workspace content hashing ([ad0fc18](https://github.com/dyphn1/Harness-everything/commit/ad0fc18260c5a716d7711cb4b83cf9f5059dd21d))
* **workflow:** batch workspace content hashing ([2cdd6e3](https://github.com/dyphn1/Harness-everything/commit/2cdd6e3dc568c9d6007ca10de76b06b47ff39880))

## [0.12.2](https://github.com/dyphn1/Harness-everything/compare/v0.12.1...v0.12.2) (2026-09-19)

### Bug Fixes

* **workflow:** admit observation-only verification at limit ([08b859e](https://github.com/dyphn1/Harness-everything/commit/08b859ef27c04a07d9a0a6faeeed52f3da986378))
* **workflow:** admit observation-only verification at limit ([8924a3c](https://github.com/dyphn1/Harness-everything/commit/8924a3cc80455592accbe81e3f2df0f4479a2d8b))
* **workflow:** allow verification probe at iteration limit ([7ce511e](https://github.com/dyphn1/Harness-everything/commit/7ce511e29ca368371d996f4cbeff02298d97434c))
* **workflow:** allow verification probe at iteration limit ([07e6ed0](https://github.com/dyphn1/Harness-everything/commit/07e6ed0b369e38f274ac099af590b12373b1ad1c))

## [0.12.1](https://github.com/dyphn1/Harness-everything/compare/v0.12.0...v0.12.1) (2026-09-19)

### Bug Fixes

* **workflow:** bind probe lease to tool timeout ([bb8c598](https://github.com/dyphn1/Harness-everything/commit/bb8c598792530f7a06f8514c51dc9905fc78935c))
* **workflow:** bind probe lease to tool timeout ([025d6eb](https://github.com/dyphn1/Harness-everything/commit/025d6eb899be92598836ddc0c25c2eced8d4d190))
* **workflow:** discard unchanged stale probe orphans ([aa8d238](https://github.com/dyphn1/Harness-everything/commit/aa8d238199285b7338edf6b87495cd7454a440ac))
* **workflow:** discard unchanged stale probe orphans ([49fa840](https://github.com/dyphn1/Harness-everything/commit/49fa8409eb337a8acb5f6149323298b0b82027e8))
* **workflow:** keep active mutation probes leased ([c62831f](https://github.com/dyphn1/Harness-everything/commit/c62831f64d6b5e3991b4cde34a0bf263c7cab2e7))
* **workflow:** keep active mutation probes leased ([23f8b3d](https://github.com/dyphn1/Harness-everything/commit/23f8b3d646747f7e538061490a1a9bbf05fb8c39))
* **workflow:** key shell probes by stable tool-use identity ([4d24ca6](https://github.com/dyphn1/Harness-everything/commit/4d24ca6f538f1c1ca0d3165c1b8adce930a8d9d4))
* **workflow:** key shell probes by stable tool-use identity ([56c24b4](https://github.com/dyphn1/Harness-everything/commit/56c24b49748d9bd74cc3fe634cce291a691baa15))
* **workflow:** persist probe observation cwd ([51c5894](https://github.com/dyphn1/Harness-everything/commit/51c58945dbed392424e4690f6be78ad68db8ecbf))
* **workflow:** persist probe observation cwd ([9e361f1](https://github.com/dyphn1/Harness-everything/commit/9e361f1233f08f2f74c376c38e5d34dab017cbae))
* **workflow:** reclaim stale mutation-probe reservations ([fe613ec](https://github.com/dyphn1/Harness-everything/commit/fe613ec7cdea09e8b535e60f8a1a6468f649006d))
* **workflow:** reclaim stale mutation-probe reservations ([62f44d0](https://github.com/dyphn1/Harness-everything/commit/62f44d0f455ea3baf14b864aa33b1c868c6ef945))
* **workflow:** settle probes from their pre-tool workspace ([e16f7da](https://github.com/dyphn1/Harness-everything/commit/e16f7da4a2290afb1603e9c82b775b4fc6872acb))
* **workflow:** settle probes from their pre-tool workspace ([a7cce6c](https://github.com/dyphn1/Harness-everything/commit/a7cce6c5d7369bd40565978534c09687c8101408))
* **workflow:** use conservative default probe timeout ([e4d4e0f](https://github.com/dyphn1/Harness-everything/commit/e4d4e0f0f31d9feed068eb98abcba961c4ee078a))
* **workflow:** use conservative default probe timeout ([1393450](https://github.com/dyphn1/Harness-everything/commit/13934502a715b1cfa3b8caa76a300b38f0059afd))

## [0.12.0](https://github.com/dyphn1/Harness-everything/compare/v0.11.7...v0.12.0) (2026-09-19)

### Features

* **contract:** add portable verification audit wrapper ([8b3e75f](https://github.com/dyphn1/Harness-everything/commit/8b3e75f3f0b3235196ab530edb528463705a95a6))
* **contract:** package shared audit runtime ([52035c9](https://github.com/dyphn1/Harness-everything/commit/52035c9dab050cf715b4e4d46b3fddf5ba099e0d))
* **contract:** sync portable verification wrapper ([3370f27](https://github.com/dyphn1/Harness-everything/commit/3370f2734388a9909ba7c809d3aef910eeee31c0))
* **eval:** add paired lesson retrieval intervention ([e239c8c](https://github.com/dyphn1/Harness-everything/commit/e239c8c7f9f4e92b2108aad670058bd319171b2d))
* **self-evolve:** emit candidate lifecycle telemetry ([0b4e684](https://github.com/dyphn1/Harness-everything/commit/0b4e684e670906ed696dfde0c04cb0c08c707c75))
* **self-evolve:** emit learning opportunity telemetry ([a3734c4](https://github.com/dyphn1/Harness-everything/commit/a3734c4830586f2b0d22b43e570a2410048c72b9))
* **self-evolve:** observe scoped lesson retrieval ([bd95230](https://github.com/dyphn1/Harness-everything/commit/bd95230d50f774310cc9b687680e1434806bdc00))
* **self-evolve:** sync candidate telemetry mirror ([aafd760](https://github.com/dyphn1/Harness-everything/commit/aafd7607e41eae8735bd939e1fb21ed6b9aee8b8))
* **self-evolve:** sync learning telemetry mirror ([bd9fff6](https://github.com/dyphn1/Harness-everything/commit/bd9fff63c616982bb8f59ba361e72afb45856342))
* **self-evolve:** sync retrieval telemetry mirror ([7b5d090](https://github.com/dyphn1/Harness-everything/commit/7b5d0905bfdff62bed6f2a300232cb9d04b4e226))
* **telemetry:** add lesson lifecycle events ([212060b](https://github.com/dyphn1/Harness-everything/commit/212060b86cea664faca67ff84d6d5694b42b06dd))
* **telemetry:** extend lesson lifecycle schema ([818e58f](https://github.com/dyphn1/Harness-everything/commit/818e58f74ff074cffa0420a5117f517c2340a54f))
* **telemetry:** report self-evolve lifecycle funnel ([01b8dcf](https://github.com/dyphn1/Harness-everything/commit/01b8dcfdbac11b8447b3800f04418ed8063d283b))
* **telemetry:** sync lesson event runtime mirror ([abdf0a6](https://github.com/dyphn1/Harness-everything/commit/abdf0a6727d30ec9aa46e074aa46d110de7185da))

### Bug Fixes

* **contract:** sync packaged audit runtime ([cd6be16](https://github.com/dyphn1/Harness-everything/commit/cd6be1641bc23eb63196f1f5a3eb3d83bb3a0e2b))
* **eval:** harden lesson retrieval fixture cleanup ([a9aa1d4](https://github.com/dyphn1/Harness-everything/commit/a9aa1d4ff0458d4d1be1a852965c73c027960a6f))
* **workflow:** activate pending Tier-3 plans atomically ([5589e8b](https://github.com/dyphn1/Harness-everything/commit/5589e8b98656e1b70501364bcd36650c255cdde1))
* **workflow:** activate pending Tier-3 plans atomically ([f0590a4](https://github.com/dyphn1/Harness-everything/commit/f0590a4ce87bacc2276ae19fdb2c0ced74d0e07a))
* **workflow:** allow Tier-2 shell outside Git workspaces ([30a4a9a](https://github.com/dyphn1/Harness-everything/commit/30a4a9a0deec098d0fdb3b638c3c6e28d441c318))
* **workflow:** allow Tier-2 shell outside Git workspaces ([1581c54](https://github.com/dyphn1/Harness-everything/commit/1581c5406540fcc2fc1158824bf7c0bbe610beea))
* **workflow:** degrade Tier-2 post-observation failures ([033777f](https://github.com/dyphn1/Harness-everything/commit/033777f9b4d683354577d5c7f549265e2df2f11b))
* **workflow:** degrade Tier-2 post-observation failures ([2aafd67](https://github.com/dyphn1/Harness-everything/commit/2aafd67eaf4edac9878cc277767e90625bb79fdf))
* **workflow:** settle unobservable Tier-2 probes conservatively ([2022a59](https://github.com/dyphn1/Harness-everything/commit/2022a5956a2a9037d585a02ef22085eebf3580c5))
* **workflow:** settle unobservable Tier-2 probes conservatively ([b78be63](https://github.com/dyphn1/Harness-everything/commit/b78be63c05b75160fa709285857489606972f1dc))

## [0.11.7](https://github.com/dyphn1/Harness-everything/compare/v0.11.6...v0.11.7) (2026-09-18)

### Bug Fixes

* Claude success path, rule-of-3 category, worktree scan ([fd8c9e7](https://github.com/dyphn1/Harness-everything/commit/fd8c9e79261a18a79883029f7179d94c18ec302e)), closes [#153](https://github.com/dyphn1/Harness-everything/issues/153) [#166](https://github.com/dyphn1/Harness-everything/issues/166) [#167](https://github.com/dyphn1/Harness-everything/issues/167) [#170](https://github.com/dyphn1/Harness-everything/issues/170)
* fail closed on unbound host notifications ([48faf8c](https://github.com/dyphn1/Harness-everything/commit/48faf8caff38e2cc77d2eae0169d6ba62767d7de))
* fail closed on unbound host notifications ([fea7201](https://github.com/dyphn1/Harness-everything/commit/fea72018ba74b6dc2cf6d273b4116a3503fdcda2))
* Host notification routing and out-of-workspace edit accounting ([508a321](https://github.com/dyphn1/Harness-everything/commit/508a32141389612f8fc1c92f89ebe4fde88cee1e)), closes [#172](https://github.com/dyphn1/Harness-everything/issues/172) [#165](https://github.com/dyphn1/Harness-everything/issues/165) [#168](https://github.com/dyphn1/Harness-everything/issues/168)
* ignore host notifications before routing ([ad355fd](https://github.com/dyphn1/Harness-everything/commit/ad355fdd98f45747b467d034adc4bf6fbcf1404b))
* ignore host notifications before routing ([ea96577](https://github.com/dyphn1/Harness-everything/commit/ea96577d6f2916261a3a4484bfdb5358c828d475))
* integrate Claude PostToolUse semantics ([6c3b447](https://github.com/dyphn1/Harness-everything/commit/6c3b447e7112c8a8984ad304de37c8819f17be27))
* integrate Claude PostToolUse semantics ([a7077e9](https://github.com/dyphn1/Harness-everything/commit/a7077e9240b76a53367198c32a9d0c2645fbbc32))

## [0.11.6](https://github.com/dyphn1/Harness-everything/compare/v0.11.5...v0.11.6) (2026-09-18)

### Bug Fixes

* **workflow:** avoid workflow rewrite after probe registration ([b9f2e06](https://github.com/dyphn1/Harness-everything/commit/b9f2e065114d70e927b6f75e7c0f7899d9e8392f))
* **workflow:** correlate mutation probes by tool-use identity ([86cd1a1](https://github.com/dyphn1/Harness-everything/commit/86cd1a1c6eaef6518936160b0c35f94a3e652cae))
* **workflow:** defer shell mutation accounting to observer ([c543fd0](https://github.com/dyphn1/Harness-everything/commit/c543fd0c41e18f05c21235ce4ffcf28864200940))
* **workflow:** discard denied shell mutation probes ([7a8757c](https://github.com/dyphn1/Harness-everything/commit/7a8757cab821e524ccdd17e416e013bfbadc4f39))
* **workflow:** fingerprint observed workspace effects ([9d8e316](https://github.com/dyphn1/Harness-everything/commit/9d8e316eb97ec7bbcd0e46ceb51491af90e57e9f))
* **workflow:** fingerprint visible content independent of staging ([a1f370e](https://github.com/dyphn1/Harness-everything/commit/a1f370e64a97b04bee4d8df23e3ffdc7552377b8))
* **workflow:** isolate mutation probes per tool call ([70d6052](https://github.com/dyphn1/Harness-everything/commit/70d6052ef02fce1125da9a20a14a4ad65d09ba93))
* **workflow:** make mutation observation single-handler ordered ([ea166e1](https://github.com/dyphn1/Harness-everything/commit/ea166e1a94cdd1725cd7242feb5b0716a4dce8b8))
* **workflow:** normalize deleted paths in fingerprint ([e5019da](https://github.com/dyphn1/Harness-everything/commit/e5019daee870e806d77d92c741a9624cd6c9bfe0))
* **workflow:** observe shell effects before state persistence ([5271655](https://github.com/dyphn1/Harness-everything/commit/5271655627344eb71ffeb8dd36b007709862b9d0))
* **workflow:** observe shell workspace mutations ([c547b39](https://github.com/dyphn1/Harness-everything/commit/c547b396bf2e3829b83ed03abeca594b7391f542))
* **workflow:** remove parallel standalone mutation observer ([20027f6](https://github.com/dyphn1/Harness-everything/commit/20027f68f5b63719ea7a96a524f49c7103586644))
* **workflow:** reserve shell mutation probes ([e7273f6](https://github.com/dyphn1/Harness-everything/commit/e7273f66010d5b0c740b87b8dbc020c8de616fe7))
* **workflow:** settle mutation probes inside state persistence ([88feaf4](https://github.com/dyphn1/Harness-everything/commit/88feaf4ee3accbd8504b745fd4e79e548c31bd6d))

## [0.11.5](https://github.com/dyphn1/Harness-everything/compare/v0.11.4...v0.11.5) (2026-09-18)

### Bug Fixes

* **workflow:** lex shell separators safely ([df1a92c](https://github.com/dyphn1/Harness-everything/commit/df1a92ca6129ea96390e463ebcaef769604742e2))

## [0.11.4](https://github.com/dyphn1/Harness-everything/compare/v0.11.3...v0.11.4) (2026-09-18)

### Bug Fixes

* **workflow:** Stop classifyShell misclassifying safe read-only chains as mutations ([96d687a](https://github.com/dyphn1/Harness-everything/commit/96d687ab4437ab19e3a743d1b9bf5113cfe52525)), closes [82/#149](https://github.com/82/Harness-everything/issues/149) [#155](https://github.com/dyphn1/Harness-everything/issues/155) [#82](https://github.com/dyphn1/Harness-everything/issues/82) [#133](https://github.com/dyphn1/Harness-everything/issues/133) [#149](https://github.com/dyphn1/Harness-everything/issues/149) [#153](https://github.com/dyphn1/Harness-everything/issues/153)

## [0.11.3](https://github.com/dyphn1/Harness-everything/compare/v0.11.2...v0.11.3) (2026-09-18)

### Bug Fixes

* **workflow:** Resolve verification-after-edit-missing without a host exit code ([e5dae03](https://github.com/dyphn1/Harness-everything/commit/e5dae03799cca594ac3e4f9d0facca6209dec3c8)), closes [#153](https://github.com/dyphn1/Harness-everything/issues/153)

## [0.11.2](https://github.com/dyphn1/Harness-everything/compare/v0.11.1...v0.11.2) (2026-09-18)

### Bug Fixes

* **workflow:** classify major workflow from active plan ([b1eae14](https://github.com/dyphn1/Harness-everything/commit/b1eae14ca5157c73ba9cf7c0f2e4b0ed122e9f77))
* **workflow:** keep pending plan isolation inert ([8b522c2](https://github.com/dyphn1/Harness-everything/commit/8b522c26589e2140bd0971365ad0569c18da6d3f))

## [0.11.1](https://github.com/dyphn1/Harness-everything/compare/v0.11.0...v0.11.1) (2026-09-18)

### Bug Fixes

* **workflow:** admit all trusted controller commands ([65ec5f3](https://github.com/dyphn1/Harness-everything/commit/65ec5f31e9d218d7c32e1d9ed82992814be79b9b))
* **workflow:** share controller command contract ([b9ba2dc](https://github.com/dyphn1/Harness-everything/commit/b9ba2dc59a5c2dce10533aad79b9a5303b921506))
* **workflow:** validate shared controller command set ([8d3247d](https://github.com/dyphn1/Harness-everything/commit/8d3247d51d8aa0f1cfa61328c1061cb239dfba6a))

## [0.11.0](https://github.com/dyphn1/Harness-everything/compare/v0.10.0...v0.11.0) (2026-09-18)

### Features

* **contract-integrity:** add trace reconciliation audit ([bb99f7a](https://github.com/dyphn1/Harness-everything/commit/bb99f7a8c29e14bd718a896ef30c7b820dcb2d7c))
* **contract-integrity:** bind evidence to current living spec ([77f203a](https://github.com/dyphn1/Harness-everything/commit/77f203a1f59d968d1a4075e3441e2113adeb0942))
* **contract-integrity:** define trace and probe schema ([d688f8a](https://github.com/dyphn1/Harness-everything/commit/d688f8a7dba66e3e7faa8e33fd3d659b09982143))
* **contract-integrity:** expose audit and regression scripts ([fa33f11](https://github.com/dyphn1/Harness-everything/commit/fa33f118b4a1995ce02feb69e76b0145d6b7e5d2))

### Bug Fixes

* **contract-integrity:** align runtime validation with schema ([b4d702a](https://github.com/dyphn1/Harness-everything/commit/b4d702a248f7f088e4ce97dee21b92250390a451))

## [0.10.0](https://github.com/dyphn1/Harness-everything/compare/v0.9.0...v0.10.0) (2026-09-18)

### Features

* **self-evolve:** add lesson candidate lifecycle ([b53a7a9](https://github.com/dyphn1/Harness-everything/commit/b53a7a9435d27ea75cf02b6b38522306cb71bdb3))
* **self-evolve:** add lesson candidate lifecycle ([2ee8c21](https://github.com/dyphn1/Harness-everything/commit/2ee8c21904546bd6049b6a8cfaa19caaff584795))
* **self-evolve:** add runtime learning opportunity emitter ([21223a2](https://github.com/dyphn1/Harness-everything/commit/21223a24ba740b6903fd6aa8bbc0b29da7c2355e))
* **self-evolve:** add runtime learning opportunity emitter ([59803a5](https://github.com/dyphn1/Harness-everything/commit/59803a5005385abf209fc8d8e9a3050cf1ebc758))
* **self-evolve:** correlate retrieval to lesson candidate ([3041df3](https://github.com/dyphn1/Harness-everything/commit/3041df3ffce37a7917db4911e9bb61a96ee0d619))
* **self-evolve:** correlate retrieval to lesson candidate ([d8e2a1f](https://github.com/dyphn1/Harness-everything/commit/d8e2a1f0acbe4e8c0afd34ce745a3359fc073ea3))
* **self-evolve:** define lesson candidate schema ([69cbb57](https://github.com/dyphn1/Harness-everything/commit/69cbb57e2a9798e4c4fe2e42c38a83bf4b3be762))
* **self-evolve:** define lesson candidate schema ([a99db38](https://github.com/dyphn1/Harness-everything/commit/a99db38a68be95fdbc1d24cbb8571b10c0c9831a))
* **self-evolve:** emit Rule-of-3 recovery candidates ([3635add](https://github.com/dyphn1/Harness-everything/commit/3635add62786bc4f73895a11ef2b12de7752333d))
* **self-evolve:** emit Rule-of-3 recovery candidates ([618260d](https://github.com/dyphn1/Harness-everything/commit/618260de246fd01cfa6c8a4da413a6f00522fe8e))
* **self-evolve:** emit verifier recovery candidates ([c125143](https://github.com/dyphn1/Harness-everything/commit/c125143f5c6f2487f0271cef40933547794cf95e))
* **self-evolve:** emit verifier recovery candidates ([46bd554](https://github.com/dyphn1/Harness-everything/commit/46bd554865ba82ac2d52a1d8980f88448e288955))
* **self-evolve:** retain promotion writer provenance ([fee88e5](https://github.com/dyphn1/Harness-everything/commit/fee88e51a7c87d03fe60ff95ae93298a3db71b82))
* **self-evolve:** retain promotion writer provenance ([1bc4b94](https://github.com/dyphn1/Harness-everything/commit/1bc4b94bcdade65fd4e094a5ed965b84b311c2b5))
* **telemetry:** add fail-open skill lifecycle adapter ([4de5ca7](https://github.com/dyphn1/Harness-everything/commit/4de5ca7e2b4b97af73bc65304fe22a667c0d5525))
* **telemetry:** add local overhead benchmark ([85284eb](https://github.com/dyphn1/Harness-everything/commit/85284ebd376b5116c2e859d428cf441d633bbbf6))
* **telemetry:** add normalized aggregation report ([a317478](https://github.com/dyphn1/Harness-everything/commit/a3174785770a6a8c8a3884fd02e10a8abc620c33))
* **telemetry:** add OpenCode lifecycle adapter ([a3c400d](https://github.com/dyphn1/Harness-everything/commit/a3c400d32511f321bfbbd34e4c67ad71af1df4fd))
* **telemetry:** add privacy-safe local JSONL sink ([ca6f8d0](https://github.com/dyphn1/Harness-everything/commit/ca6f8d0154330609692f3b9ec9d12e99b6a497f1))
* **telemetry:** define normalized event schema ([fa69e5d](https://github.com/dyphn1/Harness-everything/commit/fa69e5d2ae1f1cc5dc7e2a1b49cc90b697e72894))
* **telemetry:** expose report benchmark and test scripts ([c235a7e](https://github.com/dyphn1/Harness-everything/commit/c235a7e81ac285de68e1b41f7089b3a062cf6a98))
* **telemetry:** observe tools from existing state hook ([aa81a70](https://github.com/dyphn1/Harness-everything/commit/aa81a70d19927179a7861e5f6e3d0e5a80a1eec1))
* **telemetry:** package mechanism-only Codex skill adapter ([00b45f1](https://github.com/dyphn1/Harness-everything/commit/00b45f1dcfeee99a087ed9c8d6dcc64307965607))
* **telemetry:** wire Claude skill lifecycle ([840a9b1](https://github.com/dyphn1/Harness-everything/commit/840a9b15dc4c08e67386baaeb20cf58bfb04ef4a))

### Bug Fixes

* **self-evolve:** keep recovery capture non-blocking ([d507daf](https://github.com/dyphn1/Harness-everything/commit/d507daff7386d1d917c63cd9efdfd65916aa264a))
* **self-evolve:** keep recovery capture non-blocking ([6a478e7](https://github.com/dyphn1/Harness-everything/commit/6a478e7b6c7fbdad3f6beccd1a8fc3ad1c6b34b1))
* **self-evolve:** keep verifier capture non-blocking ([bce9de5](https://github.com/dyphn1/Harness-everything/commit/bce9de56c2fbbb65a4bec930eac0efd550c2f8b9))
* **self-evolve:** keep verifier capture non-blocking ([b517a52](https://github.com/dyphn1/Harness-everything/commit/b517a5252d6023dfe5bd7e8d1eb5d0d11bb039f2))
* **self-evolve:** preserve validated routing trigger semantics ([7dc07cc](https://github.com/dyphn1/Harness-everything/commit/7dc07cc1112d88e5234380f0b0351a7b7556b307))
* **self-evolve:** preserve validated routing trigger semantics ([15080ab](https://github.com/dyphn1/Harness-everything/commit/15080ab1df41bf3e11909526ee2c8f03a438479d))
* **telemetry:** keep unavailable host duration null ([0cdc0f1](https://github.com/dyphn1/Harness-everything/commit/0cdc0f136336314709bfffed02f305a01e76a6e5))

## [0.9.0](https://github.com/dyphn1/Harness-everything/compare/v0.8.1...v0.9.0) (2026-09-18)

### Features

* **action-gate:** classify structured tool actions ([3502f42](https://github.com/dyphn1/Harness-everything/commit/3502f4200401be029250ac503ea283f90fd5552d))
* **action-gate:** package isolated MCP adapters ([81133db](https://github.com/dyphn1/Harness-everything/commit/81133db7fffc417fdc01530db01235dcfb32f3c7))
* **action-gate:** wire Claude MCP lifecycle ([27c9e72](https://github.com/dyphn1/Harness-everything/commit/27c9e72171f7a69d1f0797356feae71d50fa02b9))
* **memory:** add deterministic scoped retrieval ([2fb175c](https://github.com/dyphn1/Harness-everything/commit/2fb175c98274bf031fd54d6d3cace321a040d63e))
* **memory:** add deterministic scoped retrieval ([bfa158b](https://github.com/dyphn1/Harness-everything/commit/bfa158b2e519460b45cbf85796549816a32c826f))
* **memory:** detect explicit persistence intent ([f438543](https://github.com/dyphn1/Harness-everything/commit/f438543f2e27ef50f419fd52d51fc606e72bac61))
* **memory:** detect explicit persistence intent ([7b37cee](https://github.com/dyphn1/Harness-everything/commit/7b37ceeab58c239ab81f6310fcc6543e64c6f194))
* **memory:** enforce workflow-authorized persistence ([987ecd1](https://github.com/dyphn1/Harness-everything/commit/987ecd1c3e5bfc2564a2c8eb3280b717041c1cb9))
* **memory:** issue workflow-bound write capability ([93c001f](https://github.com/dyphn1/Harness-everything/commit/93c001facc11c30a97d83bcc6d1debbdd5dba25d))
* **memory:** issue workflow-bound write capability ([0034f1a](https://github.com/dyphn1/Harness-everything/commit/0034f1a58724f6cf76c3bbecc06dab7b43f6c464))
* **memory:** route bounded persistence requests ([bfabb4a](https://github.com/dyphn1/Harness-everything/commit/bfabb4a27aa9db9545136a450b76037241b1becd))
* **memory:** route bounded persistence requests ([1451b7a](https://github.com/dyphn1/Harness-everything/commit/1451b7a9f64cadb857223899dffa14ca427dfda4))
* **memory:** route explicit persistence authorization ([ea275cc](https://github.com/dyphn1/Harness-everything/commit/ea275cc1b60b7211607095d21136f50f49f602d6))
* **memory:** route explicit persistence authorization ([3fb9e23](https://github.com/dyphn1/Harness-everything/commit/3fb9e23e01361128f75df8d2aea9ef9e916e74d7))
* **memory:** schema persistence intent signal ([50dfb83](https://github.com/dyphn1/Harness-everything/commit/50dfb830ff0bb4e548d36115a55fda16d7e77f8b))
* **memory:** schema persistence intent signal ([4fdd410](https://github.com/dyphn1/Harness-everything/commit/4fdd410309974def42dbd13f9a46e94ca57673b3))
* **memory:** surface authorization invariant ([88f87a2](https://github.com/dyphn1/Harness-everything/commit/88f87a2be9942a00fd85e0e383dcc015ef101313))
* **memory:** surface authorization invariant ([00c7588](https://github.com/dyphn1/Harness-everything/commit/00c7588bbf5fbdefdc472e2a0e27a40b2c0ba91e))
* **runtime:** account failed verification rounds ([4bb3ea1](https://github.com/dyphn1/Harness-everything/commit/4bb3ea1a45661672e932ae758d77482a453c46ad))
* **runtime:** add run-scoped budget accounting ([b1dc987](https://github.com/dyphn1/Harness-everything/commit/b1dc9875701c81dcd4d92ac8a882a6e16fadb909))
* **runtime:** cap parallel dispatch batches ([0c587bc](https://github.com/dyphn1/Harness-everything/commit/0c587bc963370e50698626b647a0a69c96e63aec))
* **runtime:** cap parallel dispatch batches ([42f396f](https://github.com/dyphn1/Harness-everything/commit/42f396fb6f4e3d8f91d3b7b1027cdd3c3543a65e))
* **runtime:** enforce iterative mutation budget ([8b54044](https://github.com/dyphn1/Harness-everything/commit/8b54044f27cf05608a8e192857e0362e3ff5a207))
* **runtime:** enforce replan and revision budgets ([3fae99b](https://github.com/dyphn1/Harness-everything/commit/3fae99bb28e5f2354465936fba11e8f7406be4fd))
* **runtime:** enforce worker concurrency budget ([5a7de6d](https://github.com/dyphn1/Harness-everything/commit/5a7de6daa4292047c5a623b338551324689e84bd))
* **runtime:** make workflow limits numeric ([9295ee2](https://github.com/dyphn1/Harness-everything/commit/9295ee2f9ad043abce8dc07e9b88a1210f152286))
* **runtime:** make workflow limits numeric ([2409f5b](https://github.com/dyphn1/Harness-everything/commit/2409f5bce4dd338bf9f7496d0a4a00498a9ca1e4))
* **runtime:** schema numeric workflow budgets ([7fa7a55](https://github.com/dyphn1/Harness-everything/commit/7fa7a556bebf38257c4fdf8d0837acba5ae630ce))
* **runtime:** schema numeric workflow budgets ([9cc26a1](https://github.com/dyphn1/Harness-everything/commit/9cc26a1d352eeab03dc8dc973850476f7d60b080))

## [0.8.1](https://github.com/dyphn1/Harness-everything/compare/v0.8.0...v0.8.1) (2026-09-17)

### Bug Fixes

* **router:** enforce selected workflow lifecycle ([9f3394a](https://github.com/dyphn1/Harness-everything/commit/9f3394a3ff59aaa08428e12a9a2784e7541368c4))
* **workflow:** Close lifecycle isolation gaps ([96b58e7](https://github.com/dyphn1/Harness-everything/commit/96b58e7ce2e52312880663e59380038e4bf5f985)), closes [#131](https://github.com/dyphn1/Harness-everything/issues/131)
* **workflow:** Normalize Windows worktree paths ([18ee645](https://github.com/dyphn1/Harness-everything/commit/18ee645a1a7165d01d60a964947082ad0108b93c)), closes [#131](https://github.com/dyphn1/Harness-everything/issues/131)
* **workflow:** require worktree isolation for major mutations ([9ba0098](https://github.com/dyphn1/Harness-everything/commit/9ba0098adc94fe141fca2c03f07d0883d9a56b9b))

### Fixed

- Make selected workflows persist across follow-up prompts, bind Fable runs to workflow/session identities, and require correlated stage evidence before completion (#131, #142).

- Enforce major-workflow Git worktree isolation at supported mutation hooks, check direct/patch targets and explicit shell paths, and retain isolation across scoped escape and blocked states.

- Provide bounded run entry/replan and per-stage escape commands; expose unsupported hosts and shell-sandbox limits without upgrading live-host evidence.

## [0.8.0](https://github.com/dyphn1/Harness-everything/compare/v0.7.0...v0.8.0) (2026-09-17)

### Features

* **router:** require evaluation before skipping suggested skills ([#140](https://github.com/dyphn1/Harness-everything/issues/140)) ([b959cb9](https://github.com/dyphn1/Harness-everything/commit/b959cb94afff984c4e4507f0be7f6c62dfa89961)), closes [#131](https://github.com/dyphn1/Harness-everything/issues/131)

## [0.7.0](https://github.com/dyphn1/Harness-everything/compare/v0.6.1...v0.7.0) (2026-09-17)

### Features

* **router:** make routing checkpoint observable ([#139](https://github.com/dyphn1/Harness-everything/issues/139)) ([97dc06d](https://github.com/dyphn1/Harness-everything/commit/97dc06d6b07747ba5e9c328838b8d535c9585b00)), closes [#282](https://github.com/dyphn1/Harness-everything/issues/282)

## [0.6.1](https://github.com/dyphn1/Harness-everything/compare/v0.6.0...v0.6.1) (2026-09-17)

### Bug Fixes

* **hooks:** harden atomic commit and destructive action gates ([#132](https://github.com/dyphn1/Harness-everything/issues/132)) ([e7dee3a](https://github.com/dyphn1/Harness-everything/commit/e7dee3aed9bc2c2922151743e573f62ecdd60039)), closes [#90](https://github.com/dyphn1/Harness-everything/issues/90) [#100](https://github.com/dyphn1/Harness-everything/issues/100)

## [0.6.0](https://github.com/dyphn1/Harness-everything/compare/v0.5.3...v0.6.0) (2026-09-17)

### Features

* **behavioral:** add paired benchmark contract ([42d52b3](https://github.com/dyphn1/Harness-everything/commit/42d52b3a6db89fa27cd2239726a22fe119299932))

## [0.5.3](https://github.com/dyphn1/Harness-everything/compare/v0.5.2...v0.5.3) (2026-09-17)

### Bug Fixes

* **opencode:** Install discoverable plugin and guard loadability ([5645c08](https://github.com/dyphn1/Harness-everything/commit/5645c080c794b82afd50a0206cf35d2dd3fcd54c))

## [0.5.2](https://github.com/dyphn1/Harness-everything/compare/v0.5.1...v0.5.2) (2026-09-16)

### Bug Fixes

* **release:** close semantic-release contract gaps ([79d2a76](https://github.com/dyphn1/Harness-everything/commit/79d2a76c931eaaa8928334877ca2b1195e06cce4))

## [0.5.1](https://github.com/dyphn1/Harness-everything/compare/v0.5.0...v0.5.1) (2026-09-16)

### Bug Fixes

* **rule-of-3:** parse Claude failure hook payload ([83d3106](https://github.com/dyphn1/Harness-everything/commit/83d310653d19fd72f597d119eface1c3baf5a7bd))
* **rule-of-3:** wire Claude failure hook to tracker ([11b3e9e](https://github.com/dyphn1/Harness-everything/commit/11b3e9e7a08b0394d2dd3dac78bd1464ae5881df))

## [0.5.0](https://github.com/dyphn1/Harness-everything/compare/v0.4.4...v0.5.0) (2026-09-16)

### Features

* **claude:** add plugin-only staging helper ([64e619b](https://github.com/dyphn1/Harness-everything/commit/64e619ba1add2678fac26152fe9e95a82517c03b))
* **claude:** add strict host validation helper ([8d4ba18](https://github.com/dyphn1/Harness-everything/commit/8d4ba18396bd9ed305f26849f937f3e4e0d4d1ad))

### Bug Fixes

* **claude:** add strict marketplace description ([61129e5](https://github.com/dyphn1/Harness-everything/commit/61129e5078352ad8e0af343cba10255e9d31a0f5))
* **claude:** correct hook validation diagnostic ([dd6681b](https://github.com/dyphn1/Harness-everything/commit/dd6681b5a073dcef19c17c9eda7ffbeb1cc5687f))
* **claude:** keep staging output outside checkout ([10ac0da](https://github.com/dyphn1/Harness-everything/commit/10ac0da0c0e62537490d4051bb20c9095c601831))

## [0.4.4](https://github.com/dyphn1/Harness-everything/compare/v0.4.3...v0.4.4) (2026-09-16)

### Bug Fixes

* **codex:** use portable PLUGIN_ROOT hook placeholders ([cdad922](https://github.com/dyphn1/Harness-everything/commit/cdad922baae531b9bacbf975b6149a48bca947d5))

## [0.4.3](https://github.com/dyphn1/Harness-everything/compare/v0.4.2...v0.4.3) (2026-09-16)

### Bug Fixes

* **codex:** add PreToolUse attribution adapter ([9c54688](https://github.com/dyphn1/Harness-everything/commit/9c54688efc647bb34311dae57abe8766567daf5b))
* **codex:** package PreToolUse attribution adapter ([93cb459](https://github.com/dyphn1/Harness-everything/commit/93cb4592f2b3f1ebfbed71882dd0f25579b0b469))
* **codex:** route PreToolUse through attribution adapter ([0ac9221](https://github.com/dyphn1/Harness-everything/commit/0ac922111912813635e9fbc747f7aaa22666bc94))

## [0.4.2](https://github.com/dyphn1/Harness-everything/compare/v0.4.1...v0.4.2) (2026-09-16)

## [0.4.1](https://github.com/dyphn1/Harness-everything/compare/v0.4.0...v0.4.1) (2026-09-16)

## [0.4.0](https://github.com/dyphn1/Harness-everything/compare/v0.3.6...v0.4.0) (2026-09-16)

### Features

* **action-gate:** add destructive action rule table ([fc472b0](https://github.com/dyphn1/Harness-everything/commit/fc472b04dcba1b2b27faf42e2ba69a28e49191f9))
* **action-gate:** enforce pre-action approval ([fca6ccb](https://github.com/dyphn1/Harness-everything/commit/fca6ccba4d07a18f46fa1d43b214cb10a8be122c))
* **action-gate:** mirror destructive action rule table ([4ad59aa](https://github.com/dyphn1/Harness-everything/commit/4ad59aa51e2450a761e31db524f03e0ac754b1a6))
* **action-gate:** mirror pre-action approval enforcement ([5b254ea](https://github.com/dyphn1/Harness-everything/commit/5b254eaace8e438c3e1aa969ad150256f6e07161))
* **action-gate:** wire Claude lifecycle enforcement ([eadca2f](https://github.com/dyphn1/Harness-everything/commit/eadca2fcc8a98a5467a12774f0cad7983a4252f8))
* **action-gate:** wire plugin lifecycle enforcement ([f15a500](https://github.com/dyphn1/Harness-everything/commit/f15a50074fc564ebb8cdc72bc6b2979fe323c0f2))
* **codex:** observe native permission requests ([2cb472c](https://github.com/dyphn1/Harness-everything/commit/2cb472cee3786e2f510f0e1356f7163bcd37026d))
* **codex:** package native permission observer ([c7c279c](https://github.com/dyphn1/Harness-everything/commit/c7c279c5e187ec02830c91b8925129377fe338eb))
* **codex:** wire native permission request observer ([318c6ca](https://github.com/dyphn1/Harness-everything/commit/318c6ca14ef16f1846a0f1b993b1ce0a8e13d588))
* **compatibility:** Add official platform capability matrix ([3b423e2](https://github.com/dyphn1/Harness-everything/commit/3b423e233536406a6ef58609a1471b604ed1b461))
* **fable:** add bounded ensemble evidence synthesis ([df18314](https://github.com/dyphn1/Harness-everything/commit/df1831495344cc738617c320216799146192f6af))
* **fable:** add workflow plan consumer and run-scoped contracts ([215fe26](https://github.com/dyphn1/Harness-everything/commit/215fe266a748591870c98873100e05c05d3ce1b5))
* **hooks:** add run-scoped fable contract helpers ([0fa5b39](https://github.com/dyphn1/Harness-everything/commit/0fa5b3936184c98c293d6dbe265371cd0a5f47eb))
* **hooks:** correlate stage checks with run-scoped contracts ([2be79a9](https://github.com/dyphn1/Harness-everything/commit/2be79a9f9e50417c5211698bae380c4f080c50ee))
* **hooks:** validate subagent diffs against declared write sets ([56a1521](https://github.com/dyphn1/Harness-everything/commit/56a152135b100e432a6b2666531d26f930d6a0eb))
* **installer:** Add canonical per-scope skill store with link-aware uninstall ([4ec59dd](https://github.com/dyphn1/Harness-everything/commit/4ec59dd8702abf99574aab2524e65c84ad698bef)), closes [#49](https://github.com/dyphn1/Harness-everything/issues/49)
* **memory:** screen persisted rules and record provenance ([8f0759a](https://github.com/dyphn1/Harness-everything/commit/8f0759acf013281552440990977abc87d2d7ad4e))
* **openai:** 完成外掛生命週期支援 ([bf5d75b](https://github.com/dyphn1/Harness-everything/commit/bf5d75b19c5a979cd10a90a43cba61c09e2326ca)), closes [#72](https://github.com/dyphn1/Harness-everything/issues/72)
* **plugin:** add deterministic skills submission bundle builder ([a6fc321](https://github.com/dyphn1/Harness-everything/commit/a6fc3214460fe48961ee8f6cbadda4b3f0a335d4))
* **plugin:** add OpenAI submission listing source ([f0915dc](https://github.com/dyphn1/Harness-everything/commit/f0915dc650214691f7e89af2f19ea73cd1309530))
* **plugin:** mirror bounded ensemble evidence synthesis ([3b6c3f0](https://github.com/dyphn1/Harness-everything/commit/3b6c3f0f63c205882222747434395d8fb547847e))
* **plugin:** mirror bounded ensemble modifier policy ([aa9ee20](https://github.com/dyphn1/Harness-everything/commit/aa9ee20be35582567a9877e85b6337d2dded7198))
* **plugin:** mirror bounded ensemble schema ([e8b138e](https://github.com/dyphn1/Harness-everything/commit/e8b138e5018d4a011094432acc6ceb59cf127bd1))
* **plugin:** mirror kernel ensemble modifier ([389146a](https://github.com/dyphn1/Harness-everything/commit/389146a36037d3e1cf6ecbf4317ab0d887c254c7))
* **plugin:** mirror memory persistence screening ([0b707a9](https://github.com/dyphn1/Harness-everything/commit/0b707a91a89eb3da46091314f0a3977b5a9d90e9))
* **plugin:** package Harness Everything for ChatGPT and Codex ([0ce65d0](https://github.com/dyphn1/Harness-everything/commit/0ce65d0165b4890c847f561f79f95ebfd25d81e5))
* **plugin:** prepare Harness Everything for OpenAI publication ([8e827f6](https://github.com/dyphn1/Harness-everything/commit/8e827f6b8a0027c388bb18d94a8ae127a1d06141))
* **release:** add deterministic version synchronizer ([9a75283](https://github.com/dyphn1/Harness-everything/commit/9a75283718b624b98c98da6871ec80e8e397f031))
* **release:** align OpenCode plugin version ([e1a3e87](https://github.com/dyphn1/Harness-everything/commit/e1a3e87d79ec50701107e6e4cd29afa7a4c7eaf5))
* **release:** configure semantic release ([93020dc](https://github.com/dyphn1/Harness-everything/commit/93020dcedc0f58eabe7b05b27963be71cfa52e60))
* **release:** publish from conventional commit history ([585516b](https://github.com/dyphn1/Harness-everything/commit/585516bf4fa138d71860e0c25c01bef51cb31b32))
* **release:** remove beta Claude plugin version ([cb24975](https://github.com/dyphn1/Harness-everything/commit/cb24975f64c009cd84d571b9d994eb94899a7f32))
* **release:** remove beta Codex plugin version ([4c11024](https://github.com/dyphn1/Harness-everything/commit/4c11024f6f0895238447bb229cffbf4676bbb104))
* **release:** remove beta marketplace version ([85d48a7](https://github.com/dyphn1/Harness-everything/commit/85d48a790049460ad83e565674898f01d1592915))
* **release:** remove beta package version ([e5c24dd](https://github.com/dyphn1/Harness-everything/commit/e5c24ddd2f01451735b3961463b9139eb0608111))
* **release:** remove beta portable plugin version ([f94ff42](https://github.com/dyphn1/Harness-everything/commit/f94ff424830137a1d20e02277af461dfdb3475b0))
* **router:** add bounded ensemble modifier policy ([ae25dc5](https://github.com/dyphn1/Harness-everything/commit/ae25dc5096aba4254fc42c16f7dc746be5af668d))
* **router:** add task-shape schema ([5185d75](https://github.com/dyphn1/Harness-everything/commit/5185d759e68687eb32bd45f868581405ad8be59b))
* **router:** add versioned workflow plan contract ([714bb3f](https://github.com/dyphn1/Harness-everything/commit/714bb3fb4db4d47e3808c41e2eb133eb85df4510))
* **router:** add workflow plan schema ([1ffa89b](https://github.com/dyphn1/Harness-everything/commit/1ffa89b99d3d57497031e2673a966efe26304474))
* **router:** attach ensemble modifier at kernel contract boundary ([29841fc](https://github.com/dyphn1/Harness-everything/commit/29841fce11a15de1746517488eef218d4f1bf74c))
* **router:** consume structured tier contract ([6472bde](https://github.com/dyphn1/Harness-everything/commit/6472bdefc20659347256086600b29eadf358f727))
* **router:** derive task shape and safety modifiers ([904c0bf](https://github.com/dyphn1/Harness-everything/commit/904c0bf364d57443a8b1006d6e83709b3d2171ed))
* **router:** emit structured shadow routing contract ([49fcc72](https://github.com/dyphn1/Harness-everything/commit/49fcc7267bc4e6f91b92151e8009455b37905d77))
* **router:** extend task-shape schema for phase 2 ([21d98ec](https://github.com/dyphn1/Harness-everything/commit/21d98ec3d902e27181ae2e80b402e046376bdc3b))
* **router:** extend workflow-plan schema for selected strategies ([69b4f15](https://github.com/dyphn1/Harness-everything/commit/69b4f1506da1c5624f124085215c882f64c96f77))
* **router:** make kernel consume selected workflow plan ([f9162e5](https://github.com/dyphn1/Harness-everything/commit/f9162e55aa623c25023a30ccb84dbbe601ac6d26))
* **router:** select deterministic phase 2 strategies ([b85b0e9](https://github.com/dyphn1/Harness-everything/commit/b85b0e94c3fd1c749f5d563264bd8ce06b038b9f))
* **schema:** define bounded ensemble modifier contract ([6e1fa26](https://github.com/dyphn1/Harness-everything/commit/6e1fa266bee0665d7fa7713ba00697cd66b4edfb))
* **tdd:** Add quantified quality gate ([0fd4abf](https://github.com/dyphn1/Harness-everything/commit/0fd4abf19479ab3bb250d080622ddedd61593f31)), closes [#58](https://github.com/dyphn1/Harness-everything/issues/58)
* **workspace:** consume workspace portion of workflow plan ([5b75680](https://github.com/dyphn1/Harness-everything/commit/5b756807eae8b56ebcc2ecc2b312b91e42b84d37))

### Bug Fixes

* **action-gate:** Defer matched commands to Claude Code permission modes ([7628da1](https://github.com/dyphn1/Harness-everything/commit/7628da1cbadd2b5ed2916514e8172b281aaf6e80)), closes [#107](https://github.com/dyphn1/Harness-everything/issues/107)
* **action-gate:** preserve fail-closed runtime semantics ([a959316](https://github.com/dyphn1/Harness-everything/commit/a9593166e1c6210d2c5cafe1b3f688a53b68ca1b))
* **action-gate:** sync shared runtime into plugin ([ed40429](https://github.com/dyphn1/Harness-everything/commit/ed4042973bd79afaaa0e8d1c84c067eb85ef4f3e))
* **behavioral-evals:** Correct the find-skills verdict claimed in PR [#51](https://github.com/dyphn1/Harness-everything/issues/51) ([6afa34f](https://github.com/dyphn1/Harness-everything/commit/6afa34f5f3601c32d7d04a8437ae373a9bcb514a)), closes [#52](https://github.com/dyphn1/Harness-everything/issues/52)
* **behavioral-evals:** Grant claude engine real headless autonomy, correct rubric bugs found live ([90e36c2](https://github.com/dyphn1/Harness-everything/commit/90e36c2071fb5a71e16cdc99b1060cd3d699c43b)), closes [#52](https://github.com/dyphn1/Harness-everything/issues/52) [#52](https://github.com/dyphn1/Harness-everything/issues/52)
* **behavioral-evals:** harden evidence triage ([f7bd8ec](https://github.com/dyphn1/Harness-everything/commit/f7bd8ec8fe6b8f02f55e8b45e45af5e233f4d224)), closes [#56](https://github.com/dyphn1/Harness-everything/issues/56) [#56](https://github.com/dyphn1/Harness-everything/issues/56)
* **behavioral-evals:** Harden evidence triage ([ad45453](https://github.com/dyphn1/Harness-everything/commit/ad45453a8f08d28256ae569735aa2c7125d901e8))
* **behavioral-evals:** Make execution evidence grading command-aware ([aa2235d](https://github.com/dyphn1/Harness-everything/commit/aa2235d49a97764dd6406ce5f12fc057366faa17))
* **behavioral-evals:** parse Claude stream evidence ([77efb06](https://github.com/dyphn1/Harness-everything/commit/77efb06ae91b28d07b60e7833ba96940bae612cb)), closes [#52](https://github.com/dyphn1/Harness-everything/issues/52)
* **behavioral-evals:** parse Claude stream evidence ([f5c3a46](https://github.com/dyphn1/Harness-everything/commit/f5c3a4639b15464017b344b7329c990912480516)), closes [#52](https://github.com/dyphn1/Harness-everything/issues/52)
* **behavioral-evals:** Support --model for the claude engine, correct find-skills-exposure claim ([15e4c7c](https://github.com/dyphn1/Harness-everything/commit/15e4c7c98717dea615052114be9e8033f9e4feb5))
* **boundaries:** Add shared verifier contracts ([c093c50](https://github.com/dyphn1/Harness-everything/commit/c093c50de7cd12260f0fdee3f6e6d4f6a49d2d0b))
* **ci:** Derive the release baseline and gate tag pushes with the full CI suite ([0ec04af](https://github.com/dyphn1/Harness-everything/commit/0ec04af3f4fc100eced3b464c7be919f31a8e969)), closes [#39](https://github.com/dyphn1/Harness-everything/issues/39)
* **ci:** Fetch history for historical evidence tests ([aeeb69f](https://github.com/dyphn1/Harness-everything/commit/aeeb69f43cbec76f1a4d9f8e3e6cd1483bf33664))
* **ci:** Harden issue 20 verification gates ([b482e41](https://github.com/dyphn1/Harness-everything/commit/b482e41a9448efe0504032472b86eeb1f983c6cd))
* **ci:** Make SKILL.md path notation file-relative and fail on unknown placeholders ([543c057](https://github.com/dyphn1/Harness-everything/commit/543c057b676c9e4e98f745b1758b666a6756a95a)), closes [#44](https://github.com/dyphn1/Harness-everything/issues/44)
* **ci:** Publish the workspace skip-list instead of paying tokens to inline it ([cda087c](https://github.com/dyphn1/Harness-everything/commit/cda087cff423763f2e14fd2940cc1331396de313)), closes [#44](https://github.com/dyphn1/Harness-everything/issues/44)
* **ci:** Spend path markers only where the base is not the current file ([8b2a73e](https://github.com/dyphn1/Harness-everything/commit/8b2a73ed3c2a9b83009ab3273c7fa00ccd45645a)), closes [#44](https://github.com/dyphn1/Harness-everything/issues/44)
* **claude-plugin:** avoid duplicate standard hooks registration ([314bcf1](https://github.com/dyphn1/Harness-everything/commit/314bcf1663a24f9eb32fdf342a3b1ed58c2f0006))
* **claude:** anchor plugin hooks to CLAUDE_PLUGIN_ROOT ([6a4462b](https://github.com/dyphn1/Harness-everything/commit/6a4462b85fbc79464da6be0e0e27092a36fa9fa6))
* **claude:** resolve plugin-root hook commands during install ([fdd2dd7](https://github.com/dyphn1/Harness-everything/commit/fdd2dd7cacf07e46699dec582cd734966addea88))
* **claude:** sync installer hook-root resolver into plugin ([308949a](https://github.com/dyphn1/Harness-everything/commit/308949a7840bdc26179c4772dd4fa424b84d8f7e))
* **codex:** align hook lifecycle with supported events ([8f90425](https://github.com/dyphn1/Harness-everything/commit/8f904258d6bf5e46e939facff3d734ad2baf7e63))
* **codex:** canonicalize action-gate post adapter ([82b56af](https://github.com/dyphn1/Harness-everything/commit/82b56af6195d05790573b3e75ffcf16684011d73))
* **codex:** infer action-gate outcome from PostToolUse ([0c79b11](https://github.com/dyphn1/Harness-everything/commit/0c79b110f5af9f311c80bdfaf42e94f26c5c1298))
* **fable:** serialize overlapping staged work without rejecting plan ([33e4c1a](https://github.com/dyphn1/Harness-everything/commit/33e4c1ae9dc5d74ee229c1e2b1758153f25a1f45))
* **find-skills:** Add tested host-agent exposure for ephemeral skills ([#35](https://github.com/dyphn1/Harness-everything/issues/35)) ([11fe847](https://github.com/dyphn1/Harness-everything/commit/11fe847bf6d8a1643b9487106b5519aae87b1e5a))
* **find-skills:** Trim SKILL.md under the 500-token waza hard limit ([5d66c0a](https://github.com/dyphn1/Harness-everything/commit/5d66c0a8a35fd6495b137b5578a511541ad88c30)), closes [#35](https://github.com/dyphn1/Harness-everything/issues/35)
* Harden PR [#66](https://github.com/dyphn1/Harness-everything/issues/66) behavioral evidence triage ([fcf0015](https://github.com/dyphn1/Harness-everything/commit/fcf00157597ed17ead63dcfb68e35c913b21fc2e))
* **hooks:** keep contract correlation session and path safe ([6655d83](https://github.com/dyphn1/Harness-everything/commit/6655d836394acd0e83145e35f1f20f3bd33e17aa))
* **hooks:** treat pending stage contracts as active ([ec6c265](https://github.com/dyphn1/Harness-everything/commit/ec6c2653afc97dd48ff2f9b8051d4ef57a28e03b))
* **installer:** discover native Continue and Hermes manifests ([d836760](https://github.com/dyphn1/Harness-everything/commit/d836760179e09cd08ec5aa206e439624d68d1973))
* **installer:** fail closed on malformed Claude settings ([fdec691](https://github.com/dyphn1/Harness-everything/commit/fdec691ef682ca0c4c28a4490d1be8b539ffbe9f))
* **installer:** Honor explicit uninstall scope flags over the interactive menu ([9f791d9](https://github.com/dyphn1/Harness-everything/commit/9f791d9ac39fa20a24e82ee996e71312f187b437)), closes [#48](https://github.com/dyphn1/Harness-everything/issues/48) [#49](https://github.com/dyphn1/Harness-everything/issues/49)
* **installer:** preserve pre-existing advisory files ([0299db0](https://github.com/dyphn1/Harness-everything/commit/0299db0724a789b83d8c5f3ed8b4d1a32bf68f14))
* **installer:** protect global Codex prompt ownership ([db67ac6](https://github.com/dyphn1/Harness-everything/commit/db67ac697e9f4d5beb50280f9db96f7114b99829))
* **installer:** protect global Copilot prompt ownership ([5f36651](https://github.com/dyphn1/Harness-everything/commit/5f36651d80550acea4a5d2a7c5bb532dece89e4a))
* **installer:** track Hermes global install ownership ([6967a3e](https://github.com/dyphn1/Harness-everything/commit/6967a3e33f0d2506192a16a5b705a0b04a774663))
* **installer:** use Codex native project skills path ([b4a372c](https://github.com/dyphn1/Harness-everything/commit/b4a372c6d9749c9ebd22b379bd45ce61358fffc6))
* **installer:** use Continue native global skills path ([cb0202c](https://github.com/dyphn1/Harness-everything/commit/cb0202cc518facf3836af1e377b58c10320fc6fb))
* **installer:** use Hermes native skill scopes ([d7c8275](https://github.com/dyphn1/Harness-everything/commit/d7c8275db04e71c5e6cf6b12e7b474da2fc8ecd9))
* **multi-agent-workspace:** Harden document resolution and migration ([6361f96](https://github.com/dyphn1/Harness-everything/commit/6361f96bec03741ea4a743f7284e0fdc7febeaa0)), closes [#43](https://github.com/dyphn1/Harness-everything/issues/43) [#43](https://github.com/dyphn1/Harness-everything/issues/43)
* **opencode-plugin:** Declare all five hooks and gate them in CI ([30e2e6d](https://github.com/dyphn1/Harness-everything/commit/30e2e6d6e868323d9b5af9a8cf8cb7015515879e)), closes [#37](https://github.com/dyphn1/Harness-everything/issues/37) [#20](https://github.com/dyphn1/Harness-everything/issues/20)
* **opencode-plugin:** Port enforcement plugin to opencode's real plugin API ([4ae960c](https://github.com/dyphn1/Harness-everything/commit/4ae960c15e582a7c4b23e41471d875120da8dcd6)), closes [#37](https://github.com/dyphn1/Harness-everything/issues/37) [#37](https://github.com/dyphn1/Harness-everything/issues/37)
* **opencode:** enforce reflection lifecycle ([d790e7f](https://github.com/dyphn1/Harness-everything/commit/d790e7f71d9738cea28d8d623e9c2cf857dd2793)), closes [#37](https://github.com/dyphn1/Harness-everything/issues/37)
* **opencode:** enforce reflection lifecycle ([74ffed3](https://github.com/dyphn1/Harness-everything/commit/74ffed3513aa7e9b51251a44d7c2a39298a990d1)), closes [#37](https://github.com/dyphn1/Harness-everything/issues/37)
* **opencode:** Harden reflection enforcement ([8989ab4](https://github.com/dyphn1/Harness-everything/commit/8989ab4c81ad8887359c8428eb8c3e3b5d7cc458))
* Parse top-level tool events in behavioral transcripts ([31fe8e1](https://github.com/dyphn1/Harness-everything/commit/31fe8e1cb6b193d21079dcc2c64edb712b40ac6d))
* **plugin:** align public long description with submission listing ([ab2e283](https://github.com/dyphn1/Harness-everything/commit/ab2e283424c34328f57b0373e9bc7ebab894f96a))
* **plugin:** match plugin.json manifest schema for repository and agents ([ab770ad](https://github.com/dyphn1/Harness-everything/commit/ab770ad1e9ec5489e83dbd06228fc10bd875806a)), closes [#86](https://github.com/dyphn1/Harness-everything/issues/86)
* **plugin:** Point agents at individual .md files, not a directory ([10e7512](https://github.com/dyphn1/Harness-everything/commit/10e75129ee5b19ee5c5d8872ee73195cc6c4109d))
* **release:** initialize conventional commits preset ([a0dbbf9](https://github.com/dyphn1/Harness-everything/commit/a0dbbf96f87a79de6674c95c7b99dd549d62809b))
* **release:** keep release commit compatible with commitlint ([#116](https://github.com/dyphn1/Harness-everything/issues/116)) ([27b1595](https://github.com/dyphn1/Harness-everything/commit/27b1595aef715aa696a67eaa58fc1367f0f3eba4)), closes [#115](https://github.com/dyphn1/Harness-everything/issues/115)
* **release:** make version rules explicit ([469a4ed](https://github.com/dyphn1/Harness-everything/commit/469a4edc3e2402cfd124c7764cc1b41e3387b319))
* **release:** remove beta from active skill metadata ([df2201c](https://github.com/dyphn1/Harness-everything/commit/df2201cd6508335d44fb5b14c0879808016ac742))
* **release:** use compatible changelog preset for [#113](https://github.com/dyphn1/Harness-everything/issues/113) ([9a181cf](https://github.com/dyphn1/Harness-everything/commit/9a181cf607797cd35a84a7b0e540387feda2f196))
* **release:** version changed skills during release ([333bb33](https://github.com/dyphn1/Harness-everything/commit/333bb33ceacbd5bc20be546d751bd98468e74db9))
* **release:** version only skills changed since last release ([6c74155](https://github.com/dyphn1/Harness-everything/commit/6c741557150c9156a0b31ed5713353f5a15ed21e))
* **router:** preserve invariant-first human-readable contract ([5a9baf0](https://github.com/dyphn1/Harness-everything/commit/5a9baf02e906c29e027affc9b735366526b54c3e))
* **router:** serialize unsafe explicit parallel requests ([fd02c97](https://github.com/dyphn1/Harness-everything/commit/fd02c977607b7400d9a61cbdc6648b79770a5a0b))
* **self-evolve:** Stop gating simple-rule persistence on the meta-repo's own CI ([4ab1bd8](https://github.com/dyphn1/Harness-everything/commit/4ab1bd88e11f55194e25f6bb636b164a57794eea)), closes [#54](https://github.com/dyphn1/Harness-everything/issues/54) [#52](https://github.com/dyphn1/Harness-everything/issues/52)
* **self-heal:** Identify the harness repo by package name, not source path ([f7ad891](https://github.com/dyphn1/Harness-everything/commit/f7ad891940cfa18b951d41ea3bcac80a98972e9c)), closes [#40](https://github.com/dyphn1/Harness-everything/issues/40)
* **skill-creator:** Require USE FOR/DO NOT USE FOR in the Quality Checklist ([68d9923](https://github.com/dyphn1/Harness-everything/commit/68d992350001d97fd3258a37dcc1e0d894a86c0b)), closes [#55](https://github.com/dyphn1/Harness-everything/issues/55)
* **skill:** Keep workspace contract within token budget ([7cd7956](https://github.com/dyphn1/Harness-everything/commit/7cd7956146be01221bc5e6b8bbf0d2fe21b027a0))
* **skill:** Keep workspace contract within token budget ([d360b8c](https://github.com/dyphn1/Harness-everything/commit/d360b8c70d89eaca8687821f616fe3cd9007f5ba))
* **skills:** Close Issue [#44](https://github.com/dyphn1/Harness-everything/issues/44) disclosure and path normalization defects ([27cb486](https://github.com/dyphn1/Harness-everything/commit/27cb486d0b7fbb0148df711bcfa8a1d6a355077d))
* **skills:** Trim SKILL.md bodies to fit waza's real 500-token budget ([3eeadf5](https://github.com/dyphn1/Harness-everything/commit/3eeadf5cf49ae4b00967a7901e6e157a2256ce20))
* **state:** Converge Claude/opencode runtime state onto a single global root ([ee348cd](https://github.com/dyphn1/Harness-everything/commit/ee348cdab972e2cfe08ec3277f1a89e86ecb2a74)), closes [#42](https://github.com/dyphn1/Harness-everything/issues/42)
* **state:** Fix zero-walk and cwd-default scatter in fable-mode and multi-agent-workspace ([6ac579e](https://github.com/dyphn1/Harness-everything/commit/6ac579e95632e9119a81260d4965974118c199be)), closes [#42](https://github.com/dyphn1/Harness-everything/issues/42)
* **state:** Harden workspace identity and migration ([0f3149d](https://github.com/dyphn1/Harness-everything/commit/0f3149da848b931d0c575311396b7f747122f452)), closes [#42](https://github.com/dyphn1/Harness-everything/issues/42)
* **state:** stabilize workspace identity and migration ([9dd2e3d](https://github.com/dyphn1/Harness-everything/commit/9dd2e3df3c4bfe91d8651c8344f568842687fbc1))
* **state:** stabilize workspace identity and migration ([d28a055](https://github.com/dyphn1/Harness-everything/commit/d28a055c1822a35ecc0ee96e7f578d8cb1363e96))
* **test:** close Codex Stop hook assertion ([ac1a8b6](https://github.com/dyphn1/Harness-everything/commit/ac1a8b600abc399cfa217e63a9c22ea8f08df362))
* **uninstall:** normalize global skill scope protection ([ab7ae46](https://github.com/dyphn1/Harness-everything/commit/ab7ae460a2cbf3abcf7f0da35436883d72fd0856))
* **uninstall:** remove orphaned Harness reference artifacts ([0a4d5b2](https://github.com/dyphn1/Harness-everything/commit/0a4d5b2caf0883f48aa3a22cdb97ade1f2d59823))
* **verifier:** export normalizeRepoPath for behavioral runner ([3e7b580](https://github.com/dyphn1/Harness-everything/commit/3e7b58024e9bef78299349e75f35f0c7cee37ea8))
* **verifier:** Harden consumer boundaries and mutation gates ([ef010ba](https://github.com/dyphn1/Harness-everything/commit/ef010bae835dcef736231ff07f9f09e0a6a886e8))
* **workspace:** keep skill contract compact and references explicit ([cce02bc](https://github.com/dyphn1/Harness-everything/commit/cce02bc4a1273428eae4dad586ab0a42eda2b2a7))
* **workspace:** preserve state mutation contract wording ([4cc11be](https://github.com/dyphn1/Harness-everything/commit/4cc11be2b8d94c7388320af4421e568ca51857d2))

### Changed

- **Action gate defers to Claude Code permission modes** (#107): on Claude Code, a matched destructive command no longer returns a forced `permissionDecision: "ask"`, which prompted even in auto mode. The gate returns no decision, so the session's permission mode, rules and auto-mode classifier decide. It still records the matched rule and the command SHA-256 (`deferred-to-host`, then `executed` or `rejected`). An internal error on Claude also defers and shows a `systemMessage` warning. `HARNESS_ACTION_GATE_POLICY=always-ask` restores the forced prompt. Hosts without an ask decision keep the exit-2 block.

# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [0.3.7-beta] - Unreleased

### Changed
- Prepare the next beta for the reviewed open-issue implementations (#20, #37, #42, #43, #44, #52, #56, #74, #75, #78, #82). Individual changes and verification evidence are recorded as they are integrated.

---

### Added
- **Portable Agent Plugin compatibility and platform matrix** (#75, #82): added the portable root `plugin.json`, official-source compatibility data for standalone skills versus plugins across eight agent platforms, explicit installer-target contracts, conservative status vocabulary, and deterministic gates that keep package/mechanism evidence separate from live-host evidence.
- **OpenAI/Codex lifecycle runtime compatibility** (#72): extended the local `.codex-plugin` package from session/prompt hooks to mechanism-tested `PreToolUse`, `PostToolUse`, `SubagentStart`, `SubagentStop`, and `Stop` adapters, including portable state dependencies and `apply_patch` edit tracking. Package synchronization now normalizes text EOLs for reproducible Windows/Unix output.
- **OpenAI/Codex plugin packaging and public Skills-only submission** (#74): added the repository marketplace (`.agents/plugins/marketplace.json`), local `.codex-plugin` package, synchronized copies of all 26 canonical skills, local `SessionStart` / `UserPromptSubmit` invariant hooks, OpenAI package/submission tests, deterministic Skills-only ZIP generation, and reviewer listing/test-case inputs. The local plugin mechanism boundary is explicitly separate from the public Skills-only artifact, which does not include the local lifecycle hooks.
- **Progressive disclosure and explicit skill paths** (#44): require short routed skill contracts, lazy-loaded workflow/reference detail, meaningful Mermaid coverage, and explicit `<this-skill-dir>/`, `<skills-repo-root>/`, or `<workspace>/` path bases.
- **Behavioral-eval evidence triage** (`behavioral-evals/`, #56): added structural case validation, ordered execution-evidence grading, sanitized historical archives with current-versus-historical hashes, and paired-rerun status tracking for old failures and never-run cases.
- **Shared verifier boundary contracts** (`scripts/lib/path-boundary.js`, `scripts/lib/execution-contract.js`): physical containment checks reject traversal and junction/symlink aliases, while execution evidence uses exact command/argv matching and all-or-nothing patch authorization. Deterministic mechanism coverage protects the contract for downstream verifier, workspace, installer, and plugin fixes.
- **Machine-verifiable TDD scoring gate** (`tdd/`, #58): the TDD skill routes behavior through a Mermaid path to separate unit or integration standards. Added profile-tagged source evidence, published canonical weights and calculation inputs, per-requirement and aggregate scores, mandatory PASS/FAIL gates, strict integration rerun comparison, auditable skip/N/A handling, and separate `NON_CONFORMANT`, `SOURCE_DEFECT`, and `SOURCE_CONFLICT` outcomes. `npm run tdd:quality -- <evidence.json> --output <report.json>` is the agent self-check; CI fixtures lock exact Unit and Integration scores plus malformed, incomplete, conflicting, skipped, and nondeterministic failures.
- **`--model` support for the `claude` engine in `behavioral-evals/run.js`**: `BEHAVIORAL_MODEL` now also passes `--model <value>` to the `claude -p` invocation (previously only the `opencode` engine read it). Lets a live run target a specific model, e.g. `BEHAVIORAL_MODEL=haiku node behavioral-evals/run.js run --case <id> --arm both`.
- **Full behavioral-eval skill coverage** (`behavioral-evals/cases/`, #34): added a fixture-bound baseline case for each of the 14 root skills that previously had only routing-precision coverage (`environment-detection`, `eval-harness`, `fable-discipline`, `find-skills`, `install-cognitive-os`, `multi-agent-workspace`, `rewrite-commits`, `self-evolve`, `skill-creator`, `skill-style`, `todo-driven-workflow`, `to-spec`, `to-tickets`, `using-git-worktrees`). `npm run eval:behavioral:validate` now covers all 26 shipped root skills instead of 12/26; `npm run eval:behavioral run` remains on-demand/token-costing, never CI. Live-verified on Haiku (`--engine claude`, see the harness-bug fix below) after two correction rounds: 5 EFFECTIVE (`eval-harness`, `skill-style`, `using-git-worktrees`, `to-tickets`, `to-spec`), 2 legitimate INCONCLUSIVE (`install-cognitive-os`, `fable-discipline`), 2 genuine INEFFECTIVE findings not rubric bugs (`self-evolve` treatment never wrote anything; `skill-creator` treatment wrote the Skill Contract table but omitted the required `USE FOR` section), and 5 still open (`environment-detection`, `todo-driven-workflow`, `multi-agent-workspace`, `rewrite-commits`, `find-skills` - blocked on #52 and/or an unverified prompt/turn-budget edit made after the last live run; see each case file's own note). Post-merge correction (2026-09-04): `find-skills` was briefly reported EFFECTIVE from a pre-permission-fix run where a denied tool call's permission-request text happened to mention the search command; re-run after the fix shows the skill actually works (a real search, presented correctly, never auto-applied) but #52 hides that from the grader - moved to the open/blocked list.

### Fixed
- **Verifier consumer boundary repair** (`behavioral-evals/`, `multi-agent-workspace/`, `opencode-plugin/`, `scripts/installer.js`): reject historical refs that cannot resolve, protect archive and legacy migration writes from junction/symlink aliases, require exact command evidence and atomic reflection patches, reject fixture traversal, and make global installation work outside a git checkout. Added a focused mutation gate so these protections are required by executable tests.
- **Issue #20 deterministic gate hardening**: behavioral case parsing now preserves block scalars from CRLF files, malformed skill YAML fails closed in collision detection, negative controls execute the real gates against bad fixtures, the opencode plugin runner's validation path works, and local routing checks gracefully skip when waza is unavailable. Live opencode loading and paid behavioral evidence remain explicitly unverified.
- **Claude behavioral-eval transcript measurement** (`behavioral-evals/run.js`, `behavioral-evals/transcript-parser.js`, #52): switched headless Claude runs to verbose `stream-json`, preserved legacy JSON parsing with unavailable tool visibility, and added structured tool-attempt/completion/denial evidence with fail-closed grading for partial or unrecognized streams. Paired aggregation now excludes inconclusive arms from effectiveness statistics and preserves unknown tool-count deltas as `null`.
- **Execution-safe behavioral-eval rubrics** (`behavioral-evals/transcript-parser.js`, `behavioral-evals/cases/`): command-keyed expectations now match the recorded command (including safe prefixes and script path arguments), legacy/user transcript prose cannot masquerade as execution evidence, and execution-focused cases use structured completed-tool assertions.
- **Multi-agent workspace path split** (#43): moved generated runtime metadata, roles, state, logs, router, and memory indexes into the global workspace-keyed Harness state home; document zones now resolve from root `CONTEXT-MAP.md`, repository configuration, existing conventions, or a committable fallback. The installed scaffold/indexer no longer copy generated scripts, safely migrate authored legacy records, reject symlink escapes and duplicate migration destinations, and preserve authored records on migration failure.
- **`behavioral-evals/run.js`'s `claude` engine never actually granted headless autonomy** (#52 tracks a related follow-up): `--permission-mode acceptEdits` only auto-approves file edits, not Bash/PowerShell tool calls, and a headless `-p` session has no human to answer those prompts - every case needing a shell command (git, npm, node scripts) stalled with every tool call denied, the model just describing what it would do. Every previously-committed live result (2026-08-27) used `engine: opencode` (`--auto`); the `claude` engine path was only argv-shape-tested by `ci/mechanism-2j-behavioral-runner.test.js`, never actually live-run, until testing #34/#35's new cases on Haiku exercised it for the first time on a machine without `opencode` installed. Switched to `--dangerously-skip-permissions`, matching `opencode --auto`'s autonomy in the same kind of disposable `os.tmpdir()` fixture workspace. Separately, discovered the `claude` engine's `--output-format json` trace only ever contains the model's final message, never intermediate tool calls (`opencode`'s JSONL stream does) - filed as #52 rather than fixed here, since it's a larger parser change; cases that depended on tool-call visibility are marked with a comment pointing at it instead of being rewritten around the gap.
- **find-skills exposure contract** (`find-skills/SKILL.md`, `find-skills/references/discovery-flow.md`, #35): `use-skill.js`'s fetch/cache/print mechanics already worked, but the "apply the output" instruction was passive enough that a caller handed the printed `SKILL.md` did not reliably treat it as binding — a real test reported no skill invoked. Narrowed the contract to fetch-and-print, made the caller-side apply step explicit ("treat every instruction in that output as binding for the rest of this request, exactly as if it had been loaded as a real skill"), and added `behavioral-evals/cases/baseline-find-skills-exposure.yaml`, a caller-side integration test with a local fixture standing in for the fetched output so it stays deterministic and offline. Live-run on Haiku twice (see the case file's own note): both arms passed both times, so the case is a regression floor (confirms the fetched instruction is followed with `find-skills` loaded) and not proof the wording change is what causes it — a capable model already complies with an explicit embedded directive it's told to read, skill-loaded or not.
- **Runtime state scattering into cwd-derived paths** (`scripts/lib/workspace.js`, `hooks/scripts/lib/harness-state.js`, `opencode-plugin/index.mjs`, `opencode-plugin/hooks/verify.js`, `fable-mode/scripts/model-selector.js`, `multi-agent-workspace/scripts/scaffold.js`, `scripts/installer.js`, #42): runtime state (rule-of-3 counters, stop-gate handoff timestamps, the fable-mode audit log, the opencode circuit breaker) was rooted under `getWorkspaceRoot()`, which falls back to bare `process.cwd()` when no `.git` ancestor exists - a script invoked from a fixture dir, worktree, or submodule silently re-materialized a fresh `.claude/harness-everything/state/` tree right there instead of in the real workspace. Converged onto a single global, workspace-keyed root (`~/.agents/harness-everything/workspaces/<slug-hash>/`, overridable via `HARNESS_STATE_HOME`), with one-time migration of any state a pre-fix install already scattered. The opencode plugin's own state was worse pre-fix (one flat `~/.harness-state` shared by every project on the machine - a circuit-breaker trip in one project hard-locked all the others); it now keys per workspace too. `fable-mode/scripts/model-selector.js` had zero workspace-root walk at all (the worst case in the issue's inventory) and now has one. Left alone, deliberately: five skill-owned CLI scripts (`persist-memory.js`, `register-dynamic-skill.js`, `audit-secrets.js`, `check-project-docs.js`, `evaluate.js`) that ship standalone into every install target and can't depend on the source repo's `scripts/lib/workspace.js` - their write targets are project artifacts by design, not ephemeral state. `ci/mechanism-2o-state-home-isolation.test.js` covers the issue's own repro plus the migration path.
- **Issue #42 adversarial corrections** (`scripts/lib/workspace.js`, `multi-agent-workspace/scripts/scaffold.js`, the standalone project writers, `find-skills/scripts/use-skill.js`, `opencode-plugin/index.mjs`, #42): no-context calls now use a stable unbound global bucket instead of cwd-derived identity, Windows case variants hash identically, non-git invocations refuse project writes, `.harness/multi-agent` and flat opencode state migrate even when destinations already exist, and find-skills uses the unified state home. `ci/mechanism-2u-issue-42-regressions.test.js` proves each regression against isolated fixtures.
- **Session-stable workspace identity and recoverable migration** (`scripts/lib/workspace.js`, `hooks/scripts/lib/harness-state.js`, `fable-mode/scripts/model-selector.js`, #42): hook payloads now bind a host/session identity to the first trusted workspace context so later cwd changes, nested repositories, symlink paths, and hostless follow-ups do not silently fork runtime state. Legacy platform trees are merged without overwriting newer destination files; conflicts and unsupported entries remain available for a later retry, while independent platform sources continue migrating. `ci/mechanism-2t-workspace-identity.test.js` covers host/session binding, cwd changes, conflicts, symlinks, and retry.
- **Self-repo detection** (`scripts/lib/workspace.js`): bootstrap and self-heal now identify the harness repo by `package.json` name instead of comparing against the running script's own directory, so an npx or global install no longer reports the harness checkout as drifted and recommends a repair that self-heal refuses to run. The audit also distinguishes an absent integration file from one that exists without the Harness advisory block.
- **opencode plugin, ported to the real API** (`opencode-plugin/index.mjs`, #37): the previous `plugin.json` manifest mapping `postEdit`/`preComplete` to standalone scripts was never invoked by opencode - it has no manifest-to-script mechanism and no such events. Replaced with a single ESM module exporting `tool.execute.before` (circuit-breaker hard lock), `tool.execute.after` (edit tracking) and `event` (verification gate on `session.idle`, which pushes a follow-up message via `client.session.prompt()` on failure since the event can't be blocked directly) - all three verified against opencode's plugin source. Reflection now has a tokenized report artifact lifecycle: code edits are blocked while pending, report writes are accepted through the real `(input, output)` hook arguments, read tools remain available, and repeated idle or failed prompt delivery are idempotent and retry-safe. State is isolated by workspace and session, unsafe IDs cannot escape reset containment, and the module contract and installation are documented. `ci/mechanism-2n-opencode-plugin.test.js` covers the full lifecycle, session isolation, reset safety, and hard-lock enforcement. Not yet verified: a live opencode session actually loading and firing the plugin (opencode requires Bun, not installable in this repo's environment).
- **opencode reflection enforcement hardening** (`opencode-plugin/index.mjs`, #37): reflection directives are now scoped to the `## Decision` section, corrupt breaker state fails closed, and `apply_patch` marker paths are recognized from `output.args.patchText`. The mechanism test covers each regression and restores repository-inventory parity for the remaining standalone helper.
- **Release baseline** (`ci/release-consistency-check.js`): the comparison tag is derived from the latest tag (or `--tag` / `HARNESS_RELEASE_TAG`) instead of being pinned to `v0.3.3-beta`, which had been three releases stale while still reporting PASSED.

### Changed
- **Release gate** (`.github/workflows/release.yml`): a tag push now runs the same job set as a pull request - including `test:references`, `test:release`, the waza skill-quality gate, and the windows matrix - instead of a weaker ubuntu-only subset.
- **Changelog/tag consistency** (`ci/consistency-check.js`): every released changelog heading must have a matching git tag; versions that were never tagged must say so in the heading.

### Documentation
- **Platform capability documentation consistency** (#78): centralized current enforcement/install/evidence claims in `docs/platform-capabilities.md`, aligned README/architecture/verification/mechanism/troubleshooting/audit/benchmark/agent/OpenCode documentation, and added `test:docs:capabilities` as a deterministic drift gate chained into `test:consistency` on Linux and Windows CI.
- **opencode plugin status** (`README.md`, `opencode-plugin/README.md`): updated to describe the real `index.mjs` plugin and its installation (drop into `.opencode/plugins/`, no `opencode.json` entry needed). opencode is now listed alongside Claude Code as a hard-enforcement platform, flagged as unverified in a live session pending #37's remaining step.

---

## [0.3.6] - 2026-09-01

### Added
- **Unified multi-agent workspace**: Merged launcher and workspace scaffolding into the routed `multi-agent-workspace` skill with six zones, an immutable router, a local memory indexer, selected-role launcher, and structured handoff manifest.
- **agency-agents catalog integration**: Added read-only source discovery with division metadata, specialist selection, frontmatter validation, duplicate-name/slug checks, source-revision drift protection, supported-platform validation, and explicit missing-source fallback.
- **Fresh-workspace integration coverage**: Added fixture tests for fallback, real catalog selection, idempotence, malformed catalog paths, drift, and unsupported platforms.

### Changed
- **Routing and distribution**: Replaced the two overlapping routed skills with one canonical skill, retained historical release mappings and canonical migration guidance, updated plugin/marketplace manifests, docs, and routing eval coverage.
- **Strict catalog audit**: Removed obsolete compatibility directories and stale workflow, added the missing `find-skills` workflow, aligned all 26 skill contracts/eval descriptions, and added deterministic 34-case route coverage.
- **Documentation alignment**: Corrected README/registry layer labels, per-session state paths, and unimplemented workflow claims; waza remains an explicit CI gate when unavailable locally.
- **Waza readiness**: Compressed five skill contracts below the CI token budget while retaining their routing, workflow, and enforcement semantics.
- **Self-evolve boundary**: Clarified that the host agent supplies authorized session evidence and root-cause analysis; self-evolve validates and persists the lesson without scanning host transcripts.
- **Release history cleanup**: Reworded historical entries at the capability level so the changelog does not route agents toward retired skill names.
- **Provenance**: Recorded the local agency-agents snapshot (18 divisions, 258 agents, 14 converter targets) and preserved the upstream MIT attribution without vendoring agent bodies.

---

## [0.3.5-beta] - 2026-09-01 (unreleased - never tagged; shipped in 0.3.6)

### Added
- **Fable v3 model modes**: Added explicit Haiku, Sonnet, and Opus entrypoints, named agent distribution, a deterministic model matrix/selector, required stage audit records, and visible inline fallback or blocked escalation behavior.
- **Fable routing and contract coverage**: Added positive/negative mode routing evals and deterministic selector tests for model availability, alias normalization, audit persistence, and unsupported-runtime handling.

### Changed
- **Native workflow tracking**: Removed the repository TODO CLI and its legacy behavioral test; active workflow guidance now uses the host TODO tracker or Markdown checklists.
- **Harness distribution and documentation**: Updated plugin manifests, version metadata, routing guides, audit notes, and workflow references for the Fable v3 integration.

---

## [0.3.4-beta] - 2026-08-23 (unreleased - never tagged; shipped in 0.3.6)

### Added
- **A/B Eval Harness** (`eval-framework/ab-test-harness.js`): automated with/without skill comparison to prove method effectiveness. Takes a skill + test prompt, spawns baseline (no skill) and treatment (with skill) agent sessions, grades both against a rubric, and produces a verdict (EFFECTIVE / INCONCLUSIVE / INEFFECTIVE / HARMFUL). Run `npm run test:ab` (validate, free) or `npm run test:ab:run` (costs tokens). First run on gpt-5-mini: 4/4 INCONCLUSIVE — model already performs tested behaviors by default. Results in `benchmarks/ab-test-<date>/`.
- **Word-Count Budget Check** (`consistency-check.js` section 5d): flags SKILL.md files exceeding 330 words (~500 tokens at 1.55 tokens/word). Catches token-budget violations before waza runs.
- **Installer E2E CI Job** (`.github/workflows/ci.yml`): tests `node bin/cli.js install --all -y` on a fresh temp directory on both ubuntu-latest and windows-latest.
- **CRLF frontmatter regression test** (`eval-framework/mechanism-2i-crlf-frontmatter.test.js`): copies the repo to a temp dir, converts every SKILL.md to CRLF, asserts consistency and collision gates both pass — plus a negative control that plants a duplicate description under CRLF and asserts the collision check detects it (protects against the pre-fix silent no-op failure mode). Auto-discovered by `mechanism-test.js`; runs as part of `npm test`.
- **Plugin Distribution (`.claude-plugin/`)**: Added `plugin.json` and `marketplace.json` so Harness installs as a Claude Code plugin (`/plugin marketplace add dyphn1/Harness-everything`) with the full skill catalog, hooks, and version pinning — previously only `npx github:` was supported.
- **Benchmark Evidence Infrastructure (`benchmarks/`)**: BENCHMARK_SOP.md scenarios are now executable: `benchmarks/run.js scaffold <scenario>` builds fixture workspaces (Test A–F) and prints the exact prompt; `record` commits schema-validated results (`schema.json`) bound by content hash to exported session logs ("no log, no result"); `status` prints a coverage matrix that openly reports empty cells instead of implying evidence exists.
- **Behavioral Eval Framework (`behavioral-evals/`)**: LLM-behavior-level evaluation via headless `claude -p` in throwaway workspaces with Harness fully installed. Six cases covering tier routing, circuit-breaker zoom-out, verify-before-claim, and scope discipline — including two pressure variants (deadline pressure to skip verification; sunk-cost pressure to blind-retry). Grader verdicts are auditable from recorded transcripts. Token-costing by design; never wired into CI.
- **Full Routing-Eval Coverage**: Added trigger/routing evals for all remaining 22 skills (`evals/<skill>/eval.yaml` + positive/negative tasks), bringing catalog coverage from 5/27 to 27/27.
- **Benchmark Evidence (Test A–F)**: First recorded A/B runs of all six BENCHMARK_SOP scenarios (vanilla vs Harness, opencode + gpt-5-mini, evidence logs hash-bound to records). Results: 5/6 harness cells pass; Test C (Tier 3 attention loss) graded partial — discover-first and grill-before-edit held but fable-mode milestone orchestration did not trigger. Circuit breaker (Test B) unexercised: no 3-failure loop occurred in either variant.
- **Description Collision Detection** (`eval-framework/description-collision.js`): Pairwise stemmed-Jaccard similarity over skill descriptions; fails at ≥0.75 overlap where the router cannot distinguish two skills. Guards against description drift as the catalog grows.
- **Consistency Check** (`eval-framework/consistency-check.js`): Validates SKILL.md frontmatter names match directories, both trigger sections exist, `.claude-plugin/*` manifests list exactly the on-disk skills, versions agree across package.json/plugin.json/marketplace.json, every skill has a routing eval, and every local link in README/docs resolves. A stale manifest is a router that lies.

### Changed
- **Evidence and install integrity**: Added a 12-case tier-routing matrix, hard skill-reference and release-catalog checks, paired randomized A/B metadata, explicit pressure categories, and `harness verify-install` tree/version verification. The behavioral runner now has a true no-Harness control arm and passes Windows prompts as one argv value.
- **Task tracking**: Removed the redundant `todo-cli.js` state machine and its simulation test. `todo-driven-workflow` now uses the host agent's native TODO tracker or a workspace Markdown checklist.

### Fixed
- **Token Budget Violation**: `fable-mode/execution-guardrails/SKILL.md` trimmed from 335 to 187 words (removed redundant Skill Contract table, compressed USE FOR sections). Now passes the new word-count gate.
- **CRLF-hostile frontmatter parsing**: the frontmatter regex in `eval-framework/consistency-check.js` (4 call sites: skill discovery, version-ceiling gate, nested sub-skill parent/child checks) and `eval-framework/description-collision.js` hardcoded `\n`, so any workspace with CRLF line endings (e.g. a Windows clone with `core.autocrlf=true`) reported 83 spurious consistency failures — and, worse, the collision check silently degraded to comparing 27 empty descriptions and passed as a no-op. All five sites now tolerate `\r?\n`; a new `.gitattributes` pins LF for fresh clones; and the CI `consistency` job now runs on both ubuntu-latest and windows-latest instead of ubuntu-only.
- **Corrupt AGENTS.md**: Root AGENTS.md contained only a dangling `description: "` fragment; rewritten as a full operating guide (layout, change rules, quality gates, version policy).
- **Skill Version Drift**: All skills modified after the 0.3.3-beta release now carry frontmatter version 0.3.4 (two were stale at 0.2.0); package/plugin/marketplace realigned from 0.4.0-beta to 0.3.4-beta so no version exceeds the release base.
- **Nested Sub-Skill Version Lockstep**: `fable-mode/fable-haiku` (stale at 0.3.3) and `fable-mode/execution-guardrails` (no version) now carry version 0.3.4. consistency check discovers nested `<skill>/<sub>/SKILL.md` files and requires them to match their parent skill's version; AGENTS.md rule 4 amended to codify that nested sub-skills inherit the parent version.

### Added
- **Version Ceiling Gate**: consistency check now parses every skill's metadata.version and fails if it is missing, unparseable, or numerically above the package.json version base.

### Changed
- **Legacy multi-agent description correction**: Removed claims that the legacy multi-agent scaffolding shipped runtime components; the memory indexer is generated by the agent at runtime, not distributed. Reworded the skill, authoring guidance, workflow, and routing eval to match the actual capability. No version bump: 0.3.4-beta was unreleased, so these edits landed under its heading.
- **CHANGELOG ordering repair**: the `[0.2.0-beta]` and `[0.2.0-alpha]` sections (dated 2026-07-22) sat below `[0.1.0-*]`; moved to their reverse-chronological position after `[0.2.0]`. Recorded governance exception to rule 6 (append-only): section content is unaltered; only placement changed.
- **CI**: New `consistency` job running manifest/doc-link/eval-coverage checks and collision detection on every push.
- **Version Alignment**: package.json, plugin.json, and marketplace.json now share one version string, enforced by the consistency check.

---
## [0.3.3-beta] - 2026-08-13

### Added
- **Cognitive OS Enhancements**: Implemented zero-trust evidence-driven context in `to-spec` and `to-tickets` and added comprehensive documentation.
- **Reference Checklists**: Added `security-checklist.md`, `performance-checklist.md`, and `definition-of-done.md` to the `references/` directory.
- **Mandatory Design Audit**: Enforced mandatory design audit verification step in specification skills.

### Fixed
- **Installer `--skill` flag**: Fixed `--skill` flag argument parsing in the installer script and ensured the `references` directory is copied when installing skills.

### Changed
- **Fable Mode & Specs**: Updated `fable-mode`, `to-spec`, and `to-tickets` skills to integrate the cognitive OS enhancements.

---
## [0.3.3-alpha] - 2026-08-13

### Added
- **CLI Commands (`harness next` & `harness verify`)**: Added `harness next "<prompt>"` and `harness verify` subcommands to `bin/cli.js` as thin wrappers around `tier-router.js` and `verify-gate.js`, enabling `npx github:dyphn1/Harness-everything next/verify` across all platforms (`7625a2f`).
- **Expressive CLI `--help` Interfaces**: Added CLI `--help`/`-h` options to agent-facing scripts (`todo-cli.js`, `persist-memory.js`, `register-dynamic-skill.js`, `check-project-docs.js`, and `evaluate.js`) to expose parameter schemas directly from code logic (`f1f4f11`).
- **OWASP & STRIDE Guides in Security Review**: Added OWASP patterns, STRIDE threat model guides, and `audit-secrets` script to `security-review` (`5df5844`).
- **Report Template Files**: Extracted report structures into dedicated template files for `zoom-out` (`zoom-out/templates/zoom-out-report.template.md`) and `verification-loop` (`verification-loop/templates/verification-report.template.md`) (`8b6724e`).
- **Git Worktree Concurrency Guidance**: Added Git Worktree concurrency isolation rules and cross-platform compatibility guidelines to `todo-driven-workflow` (`c3df2b3`, `c031aa1`).

### Fixed
- **Hookless Platform Routing Paths**: Fixed dead path issue in advisory text by updating hookless platforms (Codex, Cursor, Copilot, Continue, Hermes) to use `npx github:dyphn1/Harness-everything next/verify` (`7625a2f`).
- **Orchestrator Discoverability**: Surfaced `fable-orchestrator` as a discoverable sub-skill in `fable-mode/SKILL.md` and tier-router logic (`4ea61eb`).
- **Cross-Platform & Windows Compatibility**:
  - `find-skills`: Fixed Windows execution by invoking `npx.cmd` and enabling shell execution option (`2b678d6`).
  - `environment-detection`: Resolved Git Bash shell misidentification on Windows (`97c2f48`).
  - `rewrite-commits`: Prevented terminal hangs during interactive rebase by requiring explicit rebase abort on conflict (`c51a091`).
  - `verification-loop`: Removed POSIX pipeline (`head`/`tail`/`grep`) dependencies for cross-platform compatibility (`5f9c580`).
  - `execution-guardrails`: Replaced raw `sed` command suggestions with cross-platform native edit tools (`9a2fc78`).
- **Compliance Theater Prevention**: Updated `verify-gate.js` to output an explicit `UNCHECKED` warning when tests are missing instead of silently passing (`fb8c851`).
- **Self-Evolve & Path Fixes**:
  - Auto-create repo manifest directories and resolve script path references in `self-evolve` (`e0f0295`).
  - Resolved stale memory paths and relative agent definition references in `fable-haiku` (`962ff39`, `9975063`).
- **Circuit Breaker Deadlock**: Resolved tool name matching and session path deadlock in `zoom-out` (`46b4798`).
- **Manifest Loading in `to-spec`**: Fixed manifest helper module loading in `check-project-docs.js` (`142c668`).
- **Unlinked specialized-agent files**: Linked orphaned workflow/template files for multi-agent orchestration and unbound hard tool dependencies (`dbf075f`).

### Changed
- **Progressive Disclosure & Gentle Guidance**: Streamlined the commit, multi-agent orchestration, and cognitive-OS skills to follow progressive disclosure, replacing rigid commands with adaptable entrypoints (`5df5844`, `8a6a48f`, `b53d9d5`, `d84147b`, `a1234da`).
- **Path Portability**: Standardized script path invocation references across `SKILL.md` files to use `<this-skill-dir>` and `npx` commands (`30bc368`).
- **Single Source of Truth for Platform Notes**: Centralized platform availability notes across `zoom-out`, `todo-driven-workflow`, and `install-cognitive-os` to link to README's supported tools table (`8b6724e`).
- **Subagent Scope Guard Awareness**: Integrated `subagent-scope-guard` awareness across `fable-mode` and launcher workflows (`b9a4a42`).
- **Gitignore Auto-Rules**: Added auto-generated comment banner for Harness OS ignore rules in `.gitignore` (`30bc368`).

### Removed
- **Unverified Platform References**: Removed dangling, unverified Gemini CLI references and deleted the orphaned `platform-gemini.md` guideline (`e427bee`).
- **Obsolete Style Docs**: Removed obsolete `STYLE.md` and updated missing single-skill templates in `repo-docs` (`2d98ceb`).

---
## [0.3.2-alpha] - 2026-07-28

### Fixed
- **Platform Self-Heal Overkill**: Completely redesigned the environment and workspace detection algorithm in `self-heal.js` and `bootstrap.js`. Replaced the overly-broad binary if-else check (which fell back to auditing and generating files for all other 5 non-Claude platforms when Claude Code env was absent) with a precise dual-track platform detection strategy based on environment variables (like `TERM_PROGRAM`, `CURSOR_SANDBOX`, and `GITHUB_COPILOT_CHAT`) and existing configuration files. This ensures that the self-healing and bootstrap processes only target and audit platforms that are actively used or pre-configured in the project, eliminating accidental file pollution for other platforms.
- **Gitignore Suffix Matching**: Appended `.github/harness-everything/state/` to the ignore rules to prevent tracking state files for the Copilot integration.

---
## [0.3.1-alpha] - 2026-07-28

### Added
- **Expanded Routing Keywords**: Expanded routing keywords derived from user history and resolved regex preemption in `tier-router.js`.
- **Adjusted Default Skills**: Adjusted default skills configuration and unified command-line option indicators within the installer.

### Fixed
- **Legacy Hook Identification**: Supported robust legacy hook identification during global uninstallation.

### Changed
- **Pipeline Refactoring**: Integrated `grill-me` and `grill-with-docs` into a cohesive companion pipeline.

---
## [0.3.0-beta] - 2026-07-27

### Added
- **Modular Mechanism Tests**: Completely split the monolithic mechanism-test suite into 8 isolated, highly cohesive `.test.js` modules (`mechanism-2a` through `mechanism-2h` under `eval-framework/`) for superior traceability and ease of debugging.
- **Unified Test Helper**: Created `eval-framework/test-helper.js` managing mock execution directories, teardown life cycles, and child processes safely across all mechanism test runs.
- **Selective Gitignore Exclusion Tests (`mechanism-2g`)**: Added full validation tests for selective `.gitignore` exclusion algorithms across different developer platforms.
- **Installer & Manifest Serialization Tests (`mechanism-2h`)**: Implemented complete testing coverage for the installer manifest, metadata parsing, dynamic-skill registration, and automatic cleanup of empty manifest files.

### Fixed
- **Platform Gitignore Exclusion Overkill**: Fixed a critical bug in `hooks/scripts/lib/platforms/*.js` where the installer incorrectly added the entire workspace-level `.claude/skills` (or `.cursor/skills`, `.github/skills`, etc.) to `.gitignore`, silently blocking developers from committing their custom project-specific skills to version control. It now dynamically reads each skill's `SKILL.md` frontmatter and only ignores verified Harness core/system skills, keeping custom skills fully trackable.
- **Redundant Gitignore Suffix Matches**: Optimized platform ignore matching (`isMatch` in platform helper modules) to prevent appending redundant nested directories to `.gitignore` when parent directories (e.g. `.claude/` or `.cursor/`) are already broadly ignored.

### Changed
- Refactored `eval-framework/mechanism-test.js` to serve as a dynamic test orchestration runner. It auto-discovers all mechanism test suites, executes them sequentially under isolated environments, and outputs a clean console summary table at the end.
- Updated `VERIFICATION.md` and `docs/audit.md` to reflect the newly modularized test suites, raising the system-wide test coverage and capability scorecard to 9.0/10.

---
## [0.3.0-alpha] - 2026-07-26

### Added
- **`to-spec`**: adaptive spec/doc skill (feature spec, CLI/API reference, schema-doc, or dev-doc shape) chained after `grill-with-docs`/`grill-me`, advisory-only, with a one-time `check-project-docs.js` setup gate persisted in this repo's own `manifest.json`.
- **`to-tickets`**: breaks a `to-spec` doc (or an already-settled plan/conversation) into tracer-bullet tickets with declared blocking edges, reusing `to-spec`'s project-docs gate rather than a second interview.
- **`find-skills`**: external skill discovery via skills.sh/`npx skills`, defaulting to a zero-footprint ephemeral apply (content-addressed OS-temp cache) instead of caching third-party metadata in `manifest.json`; permanent install (`npx skills add`) remains an explicit, rare opt-in.
- Self-evolve's dynamic skills now register in `manifest.json` and get precise trigger matching from `tier-router.js`, so a lesson learned in one session is auto-surfaced in later ones.
- CI: `.github/workflows/ci.yml` runs `npm test` on push/PR across `ubuntu-latest` and `windows-latest`.
- `verify-gate.js` now runs the target project's real `lint`/`test` scripts (via the detected package manager) instead of a simulated stub, with a self-recursion guard (`HARNESS_SKIP_PROJECT_CHECKS`).

### Fixed
- `tier-router.js` resolved `workspaceRoot` via a `__dirname` offset that only ever worked inside this source repo — real installs could never find their `manifest.json`, silently killing dynamic-skill auto-discovery outside of development. Now walks up from `cwd` to the nearest `.git`.
- Installer's legacy-skills cleanup deleted `self-evolve`'s entire `skills/generated/` directory on every install/uninstall of Claude Code skills. Now only removes non-generated legacy subdirectories.
- `self-regression`'s syntax-check phase didn't cover `to-spec`/`to-tickets` scripts.
- Dynamic skill registration: removed an unconditional manifest rescan firing on every memory persist, tightened fallback trigger inference, made `triggers:` a required dynamic-skill frontmatter field, and fixed a broken Mermaid fence in `docs/workflows/skill-creator.md`.

### Changed
- Cognitive OS "iron laws" decoupled from one shared file and woven directly into the specific skill phase each governs.
- `tier-router.js`'s keyword/guide tables extracted into a sibling `routing-keywords.json` (fails open to Tier 1 if the file is missing or invalid).
- README and `docs/reflection.md` updated to describe six core modules (was five) and both `self-evolve` persistence paths (simple rule vs. dynamic skill).

### Documentation
- README restructured to be user-facing; audit scorecards, the 2026-07-23 mis-measurement incident, and the per-cycle change log moved to new `docs/audit.md`.
- New "What Gets Installed (and How to Remove It)" README section.
- `harness-everything/SKILL.md` section numbering fixed (§5 registry now precedes §6) and tier-following wording aligned with the router's actual output.

---
## [0.2.1] - 2026-07-24

### Fixed
- **Global skill installs landed one directory too deep**: `--global`/`-g` installs (all platforms share this one code path) copied skills to `~/.agents/harness-everything/skills/` instead of the documented `~/.agents/skills/` (see `bin/cli.js`'s own `-g, --global` help text, and the legacy-fallback scan `scripts/lib/skills.js` already expected at that path). Corrected in `scripts/installer.js` to match the same convention already used locally: `harness-everything/` holds manifest bookkeeping only, skill content lives in the native/shared `skills/` folder next to it. `~/.agents/harness-everything/manifest.json` is unchanged; uninstall's final global sweep was updated to match.
- **Duplicate lines could accumulate in `.gitignore`**: `ensureHarnessStateIgnored` (`hooks/scripts/lib/harness-state.js`) runs once per hook-invoked subprocess with no cross-process lock around its read-then-append, so two invocations firing close together could both decide the same ignore pattern was missing and both append it. It (and the installer's own `scripts/lib/gitignore.js` writer, which shares the identical shape) now collapses exact-duplicate non-comment/non-blank lines on every write, so a duplicate from a lost race self-heals on the next invocation instead of accumulating.

---
## [0.2.0] - 2026-07-23

### Added
- **Multi-Platform State Isolation Strategy**: Designed and created a registry for developer platforms (`claude.js`, `cursor.js`, `copilot.js`, `continue.js`, `codex.js`, `hermes.js`, `worktrees.js`) dynamically managing state folders (`getStateDir`) under respective tool namespaces (e.g. `.github/harness-state/`, `.cursor/harness-state/`) instead of hardcoding `.claude/harness-state/`.
- **Runtime and Install-Time Auto-Ignore Defense**: Automated self-exclusion by writing active platform patterns directly to `.gitignore` seamlessly during both runtime execution checkpoints and local setup/installation.
- **Per-platform install manifest**: every install now writes `<platform-dir>/harness-everything/manifest.json` (e.g. `.claude/harness-everything/manifest.json`, and a shared `~/.agents/harness-everything/manifest.json` for global scope), recording exactly which skill directories this package put where. All 23 `SKILL.md` files now carry `author`/`version` frontmatter, which the manifest cross-checks against before ever removing a directory.

### Fixed
- **Uninstall could delete content it didn't install**: `uninstall --skills`/interactive "Remove ALL" used to list every subdirectory under shared skill folders (`~/.agents/skills`, `.harness/skills`, …) as "installed," including a user's own manually-placed skills and `self-evolve`'s locally-generated `skills/generated/*`. Global uninstall additionally `rm -rf`'d all of `~/.agents` outright. Removal is now manifest-driven and author-marker-verified per skill, and global uninstall only ever touches its own `harness-everything/` subfolder — never `~/.agents` itself.
- **Claude hook removal false-positive**: the fallback matcher removed any hook whose command merely *contained the substring* "harness," which could catch an unrelated hook from another tool. Removal now keys solely off the `harness:` id namespace every hook this package ships already carries.

### Changed
- **`scripts/installer.js` split into `scripts/lib/`**: the single ~1200-line file (TUI, hook merge, advisory-text injection duplicated twice, skill copy, gitignore upkeep all mixed together) is now an orchestrator over `lib/manifest.js`, `lib/skills.js`, `lib/claude-hooks.js`, `lib/advisory-text.js`, `lib/gitignore.js`, `lib/prompts.js`, and `lib/workspace.js`.
- **Local runtime state relocated under `<platform-dir>/harness-everything/`**: the self-invented top-level `.harness/` root (Claude's manifest + skill copies) is retired in favor of `.claude/harness-everything/{state,skills,manifest.json}` — a subfolder of Claude's own directory that nothing else creates, so it can be added/removed as a unit. Each other platform's own `harness-state/` similarly moves to `<platform-dir>/harness-everything/state/`, alongside its own new `manifest.json`. Skill locations for Cursor/Copilot/Continue (`.cursor/skills`, `.github/skills`, `.continue/skills`) are unchanged. A one-time migration step removes any leftover `.harness/` on next local uninstall.
- **Codex skill target corrected from `.agents/skills/` to `.codex/skills/`**: `.agents/` was never a real Codex CLI convention — Codex's actual project-scoped home is `.codex/` (`.codex/skills/` for project skills, `.codex/config.toml` for CLI/sandbox config), confirmed against OpenAI's own docs. This bug predated this release. `getInstalledSkills` still scans the old `.agents/skills/` location as a legacy fallback so existing wrong-location installs remain discoverable and cleanly removable.
- **Author attribution**: `author` frontmatter across all 23 `SKILL.md` files, `package.json`, and the `HARNESS_AUTHOR` constant `scripts/lib/skills.js`'s uninstall safety check matches against, updated from `Harness Core Team` to `Miya Daniel | Harness Core Team`.

### Documentation
- Removed dangling `docs/reports/` links from `README.md`, `VERIFICATION.md`, `harness-everything/SKILL.md`, `skill-creator/SKILL.md`, and `skill-creator/references/quality-principles.md` — the referenced audit report files were removed from the repo; `VERIFICATION.md`'s own instruction to store *future* reports under `docs/reports/` is unaffected.

## [0.2.0-beta] - 2026-07-22

### Fixed
- **`uninstall` command unreachable via CLI**: `bin/cli.js`'s command dispatcher never had a `case 'uninstall'` - `scripts/installer.js` has handled `uninstall` internally since it was added, but the CLI entrypoint's `switch` fell through to `default` and printed `[Error] Unknown command: "uninstall"` before ever reaching it, making `npx github:dyphn1/Harness-everything uninstall` unusable regardless of flags. Added the missing case (routes to the same `runInstaller` path as `install`, since `installer.js` reads the command off `process.argv` itself) and documented `uninstall`'s flags in `--help`.

### Added
- **Continue.dev and Hermes Agent platform support**: `scripts/installer.js` now accepts `--continue` and `--hermes` (also included in `--all`). Continue.dev gets a dedicated `.continue/rules/harness.md` rule file (YAML frontmatter, `alwaysApply: true` — Continue's native rules format is one Markdown file per rule rather than a single shared file, so unlike Cursor/Copilot/Codex, Harness never appends into an arbitrary pre-existing file); global scope writes to `~/.continue/rules/harness.md`. Hermes Agent ([Nous Research](https://hermes-agent.nousresearch.com/)) gets `.hermes.md`, which Hermes auto-loads into its system prompt alongside `AGENTS.md`/`CLAUDE.md`/`.cursorrules` if present — project scope only, since Hermes has no documented global project-instructions equivalent (`--global --hermes` is a deliberate no-op with an explanatory message, not a guess). Both platforms are advisory-only (no hook/exit-code mechanism), matching Cursor/Copilot/Codex. `harness-everything/scripts/self-heal.js` and the uninstall path cover both new touchpoints. Updated `README.md`, `docs/architecture.md`, `VERIFICATION.md`, and `BENCHMARK_SOP.md` accordingly.

### Fixed
- **Runtime state scattered across the tree**: 4 of the 12 scripts that touch `.harness/*` state (`context-compact.js`, `rule-of-3.js`, `rule-of-3-tracker.js`, `harness-everything/scripts/todo-cli.js`) resolved their state directory from `process.cwd()` directly instead of walking up to the git root the way the other 8 did — a hook firing with a `cwd` that wasn't the repo root would create a fresh, orphaned `.harness/` wherever it stood. All state-path resolution is now centralized in one helper (`hooks/scripts/lib/harness-state.js`), so every script agrees on where state lives.

### Changed
- **Runtime state moved to `.claude/harness-state/`, scoped per Claude Code session**: `.harness/` mixed two unrelated things — the installer's local skill-copy target (`.harness/skills/`, a peer of `.cursor/skills`/`.github/skills`, untouched by this change) and pure runtime state (handoff/verification timestamps, circuit-breaker counters). The latter now lives at `.claude/harness-state/`. Hook-owned files (`handoff-state.json`, `stop-gate-state.json`, `subagent-scope-state.json`, `rule-of-3-state.json`, `context-compact-state.json`, `atomic-commit-state.json`, `zoom-out-report.md`) are scoped under `sessions/<session_id>/`, so two Claude Code sessions open on the same repo no longer share — and stomp — each other's edit/verify timestamps or breaker counts. `contracts/*.json` (written proactively by fable-orchestrator, which has no clean way to learn its own `session_id`) and `todo-state.json` (written via a plain CLI call, not a hook) stay shared across sessions, matching prior behavior — collision there is a narrower, lower-stakes edge case than the timestamp/counter files. `rule-of-3.js` keeps its no-stdin fast path for the common case (nobody's breaker tripped anywhere) via a cheap scan across session directories, only paying to read the hook payload once some session actually trips. `bootstrap.js` now also prunes session directories untouched for 14+ days, since nothing else purges them the way an OS temp directory would. `scripts/installer.js uninstall` removes `.claude/harness-state/` alongside the existing `.harness/` cleanup. Updated `VERIFICATION.md`, `docker-verify.sh`, `docs/architecture.md`, `fable-mode/CONTRACT-FORMAT.md`, `fable-mode/agents/fable-orchestrator.md`, and all affected `SKILL.md` state-mutation references accordingly.

## [0.2.0-alpha] - 2026-07-22

### Added
- **`skill-creator` skill**: merges principles from `mattpocock-skills/writing-great-skills` (predictability, information hierarchy, pruning, leading words, failure modes) and Anthropic's `skill-creator` (anatomy, progressive disclosure, testing workflow) into a Harness-native authoring/audit/testing workflow, reconciled against the existing Skill Contract convention rather than replacing it. Ships with a Quality Checklist and a Dynamic Skill Generation Contract that `self-evolve` now requires before packaging a session insight into a durable skill (written to `.harness/skills/generated/`, with `draft -> active -> deprecated` lifecycle metadata). Registered in `harness-everything/SKILL.md` §5 and `tier-router.js`'s skill-authoring keyword block.
- `docs/workflows/skill-creator.md`, matching the existing per-skill workflow-diagram convention (Behavior Workflow / Triggering & Routing Path / Real-World Use Case / Verification Check).
- **Skill Contract coverage**: All 25 `SKILL.md` files now carry a `📋 Skill Contract` table (Trigger/Input, Expected Output, State Mutations, Enforcement Gate) - up from 10/25.
- **Behavioral test wiring**: `eval-framework/behavioral-test.js` (the `todo-cli.js` state-machine E2E test) is now actually executed as Phase 3 of `npm test` / `self-regression.js`. It previously existed but was never invoked by any script, so it never ran automatically.

### Fixed
- **Installer uninstall safety**: `scripts/installer.js uninstall -y` no longer implicitly wipes global state (`~/.agents`, VS Code global prompts, global `.claude`/`.cursorrules`) just because it happens to detect a prior global install. Global removal now requires an explicit `--global`/`-g` flag, matching the interactive flow's existing unchecked-by-default behavior. The bug spanned two independent code paths (config removal and skill removal); both are fixed. Found via live testing on 2026-07-21 - a bare `uninstall -y` run from an unrelated test repo deleted real global Harness state.
- **Cross-file duplication**: the 33-line "ADHD-Friendly Output Shaping" block was duplicated verbatim across `install-cognitive-os/SKILL.md`, `harness-everything/SKILL.md`, and `AGENTS.md`. Consolidated to a single source (`install-cognitive-os`), with the other two replaced by a one-line pointer.
- **`tier-router.js` description drift**: six skills (`environment-detection`, `verify-before-claim`, `verification-loop`, `using-git-worktrees`, `fable-mode`, `grill-with-docs`) had inconsistently reworded one-line descriptions across the file's separate keyword blocks - including one outright inaccurate description of `verify-before-claim` (mislabeled as validating test assertions instead of external framework/API claims). Unified to one wording per skill everywhere it appears.
- `skill-style/SKILL.md`: removed a large copy-paste duplication of its own Skill Contract format example and Tone & Voice section.
- `AGENTS.md`: fixed a mislabeled `# Copilot Instructions` heading (the file is Codex's `AGENTS.md`, not Copilot's `.github/copilot-instructions.md`).
- `harness-everything/SKILL.md`: fixed a dangling pointer to a non-existent `harness-everything/adhd-output-shaping` path.

### Documentation
- **Skill quality audit**: Added `docs/reports/skill-quality-audit-writing-great-skills-2026-07-22.md`, a rule-based audit of all `SKILL.md` files against `mattpocock-skills/writing-great-skills` and Anthropic's `skill-creator`, with file:line evidence for every finding, a routing-consistency verification for the `install-cognitive-os` / `todo-driven-workflow` / `self-evolve` triad, and a record of the fixes applied above.
- **External evaluation report**: Added `docs/reports/evaluation-report-gemini-3.1-pro-2026-07-21.md`, an independent strict audit scoring the system 2-4/10 across the five core verification criteria (skill contract completeness, routing accuracy, test coverage, configuration balance, workflow conformance). The router fix (`f87bf34`) and the Skill Contract rollout (`7b2d04f`, completed above) were made in direct response to its findings.

### Corrected
- Removed a changelog entry from 2026-07-21 that claimed a self-authored "9.0/10 (Excellent)" evaluation and referenced `docs/reports/evaluation-report-harness-strict-2026-07-21.md`. That report was only ever committed on an unmerged branch (`test-fresh-env`) and never existed on `main`; several of its "PASS" rows were self-reported as untestable ("stdin not a TTY, cannot test directly") rather than actually run - an excuse that doesn't hold, since the same mechanism checks run fine over stdin in practice (see VERIFICATION.md §2). The external Gemini audit above is the only evaluation report that exists on `main`.

## [0.1.0-beta] - 2026-07-20

### Added
- Implemented strict boundaries and self-healing mechanisms for Harness core.
- Added interactive setup and modular skill installation to the installer.

### Changed
- Promoted to beta release for broader testing and validation of the Harness OS capabilities.
- Renamed references from `harness-skills` to `harness-everything` across the codebase.

### Documentation
- Updated `git-commit` guidelines to disallow blank lines between bullet points in the Angular style guide.

## [0.1.0-alpha] - 2026-07-20

This is the initial alpha release of **Harness OS** — a lightweight, local behavior and orchestration runtime that wraps around AI development sessions to enforce self-regulation, prevent token-wasting infinite loops, and eliminate environment hallucinations.

### Added

#### 1. Core Behavior Layer & Guards (Circuit Breaker & Context Safety)
- **`rule-of-3`**: Fail-safe circuit breaker. Tracks command failure signatures. If a command/test fails 3 times with the exact same signature, it locks mutating tools and triggers the **Zoom-Out Reflection Protocol**, requiring a structured diagnosis report (`zoom-out-report.md`) to release or escalates to a human.
- **`boundary-guard`**: Limits oversized file reads (preventing >600KB reads) and logs warnings to shield the model from "lost-in-the-middle" context degradation.
- **`stop-gate`**: Bounces the end of an edit turn once to ensure that file changes are always verified by a compiler/test command.
- **`subagent-scope-guard`**: Protects out-of-scope files from being accidentally modified by background or subagent processes.
- **`state-persist` (WAL)**: Write-Ahead Logs that preserve agent failure signatures and recovery status across tool invocations.

#### 2. Task Routing Engine
- **`tier-router`**: Triages user requests into three precise execution tiers:
  - **Tier 1 (Direct Edit)**: Small bugfixes, typos, or single-file changes.
  - **Tier 2 (TDD Red-Green-Refactor)**: Standard features requiring tests and validation loops.
  - **Tier 3 (Macro Multi-Agent Flow)**: Comprehensive architectural refactoring requiring multi-agent delegation.

#### 3. Environment Detection & Preflight Audit
- **`preflight`**: Automatically executes at session startup to print a diagnostic block identifying the Host OS (Windows/macOS/Linux), active shell, and package managers, neutralizing path and shell command hallucinations.

#### 4. Multi-Agent Scaffolding & Specialized Workflows
- **Multi-agent scaffolding**: Templates and workflows for spinning up context-specific specialized subagents (`backend-developer`, `memory-keeper`, `requirement-analyzer`, etc.).
- **`fable-mode`**: Specialized multi-agent orchestrator for bulk text processing, validation, and verification (with Orchestrator, Verifier, and specialized Worker agent roles).

#### 5. Evaluation & Verification Suite
- **`eval-framework`**: Automated evaluation cases (case 1 to 5) covering multiple complexity levels and support for multi-language (en/zh) prompt classification.
- **`VERIFICATION.md` & `docker-verify.sh`**: A comprehensive mechanism verification test suite that locally executes sandbox environment simulations to prove terminal blocking and self-recovery behaviors.
