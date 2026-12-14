# U-01 Metadata Plan Questions

The library already stores the original bytes, the version ids, the cleaned web address or the remembered local-file identity, the first-saved date, and the course a document is filed in. A metadata edit must not change those bytes or version ids.

This route can change only the labels below. `expectedRevision` is not a label. It is the number the client last read, so a newer edit is not overwritten.

| Field           | What it is                                                                            | What it is not                                                               |
| --------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `title`         | The name shown for this document.                                                     | The file's bytes, the cleaned web address, or the local file's display name. |
| `folder`        | One text label, such as `Lectures`.                                                   | A folder tree, and not a second course.                                      |
| `tags`          | A list of short text labels, such as `deadline`.                                      | A course, and not a search index.                                            |
| `authorityNote` | Text the student typed about who the source is.                                       | A switch that turns the file into an instructor update.                      |
| `course`        | The destination course when the student moves the document. It has an id and a title. | A change to the original bytes.                                              |

## Question 1

A student fixes one label and does not mention the others. For example, the request includes a new `title` and does not include `folder`, `tags`, `authorityNote`, or `course`.

What should happen to a field that is not in that request?

A) Leave the stored value as it is. To clear a label, the request sends that field empty: `""` for title, folder, or authority note, and `[]` for tags. The course stays unless the request includes a destination course.

B) The request must include every field. A field that is left out is cleared.

C) Other (please describe after [Answer]: tag below)

[Answer]: B. requests must always contain all fields, even if unchanged.

## Question 2

The inbox is the list of saved files that are not in any course. Search and answers cannot see them. A course move already has a destination: the student names the other course, and the file leaves the old course.

The only case that wants the inbox instead is: the file was filed in the wrong course, and the student does not yet know the right course. They want it out of that course's search until they choose. Sending an empty course on the same request as a title change could do that by accident.

Should this metadata route be able to put a filed document back in the inbox?

A) No. Leaving `course` out keeps the current course. Naming a course moves it there. Putting a filed document back in the inbox, if we need it later, is a separate explicit action, not an empty course on this route.

B) Yes. A destination course of null, or an empty course id, moves the document back to the inbox on this same route. The bytes stay.

C) Other (please describe after [Answer]: tag below)

[Answer]: B - but need to be careful. only accept empty destination course if the folder is empty. cannot have a folder within an inbox, correct?
