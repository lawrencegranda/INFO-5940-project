# U-01 Infrastructure Design Questions

The laptop, SQLite, one library process, in-process jobs, loopback, and optional local Ollama are already decided. These two details are not.

## Question 1

Where should a student's saved courses live on the laptop?

A) Outside the project, in the operating system's application-data folder. On a Mac that folder is `~/Library/Application Support/Course Copilot/`. A git pull leaves saved courses where they are. The README has to tell a teammate how to find the folder.

B) Inside the project, in a folder named `data/` that git ignores. The database and original files sit next to the code, which is easy to find during the demo. The ignore rule has to hold so those files are never committed.

C) Other (please describe after [Answer]: tag below)

[Answer]: I think B is better because we can inspect/debug during demo, and it's the same regardless of OS. We need to be careful with comitting them, and should be easy to reset state.

## Question 2

How does the Chrome extension find the library?

A) Always the same address: `127.0.0.1` on a fixed port. The earlier technical note used port 4310. If another program already has that port, the library does not start, and the student sees that reason.

B) The library picks a free port and writes it into a small file in the data folder. The extension reads that file. This still works when the usual port is taken. The file has to match the running library.

C) Other (please describe after [Answer]: tag below)

[Answer]: I like B because it is fail-proof. But need to think if there are better ways? Or this is the best we can do? But dont want to complicate/overengineer. SO maybe that is good enough. And need to check no reserved ports or nothing weird.

## Question 3

Question 2 prefers a free port, and asks for a check before we add machinery. A Chrome extension cannot read a file in the project. Reading `data/port` would need a native helper or a port the student pastes in by hand. Port 4310 is an ordinary application port. Ports below 1024 are the privileged ones, and 4310 is not one of them. Ollama's usual port is 11434, outside this range.

Which way should the extension find the library?

A) Always `127.0.0.1` port 4310. The extension has that address built in. If the port is already taken, the library does not start and shows that reason.

B) The library uses the first free port from 4310 through 4319. The extension tries that same short list and keeps the one that answers as Course Copilot. No port file and no native helper.

C) Keep a port file, and add the extra step that lets the extension learn it. That is a native helper or a port the student copies into the extension.

D) Other (please describe after [Answer]: tag below)

[Answer]: For the sake of simplicity, we will do (A), with a possilbe future extension to (B) if needed.
