use std::sync::Arc;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};
use tokio::sync::{Mutex, RwLock};
use matrix_sdk::{
    Client,
    store::RoomLoadSettings,
    authentication::{matrix::MatrixSession, SessionTokens},
    config::SyncSettings,
    ruma::{
        events::room::message::{
            MessageType, OriginalSyncRoomMessageEvent, Relation, RoomMessageEventContent,
        },
        events::relation::Thread,
        OwnedEventId, RoomId, UserId,
    },
};

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct MatrixMessageDto {
    pub id: String,
    pub room_id: String,
    pub room_name: Option<String>,
    pub sender: String,
    pub sender_display_name: Option<String>,
    pub content: String,
    pub timestamp: u64,
    pub formatted_time: String,
    pub in_reply_to: Option<String>,
    pub thread_root_id: Option<String>,
    pub is_thread_reply: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct MatrixRoomDto {
    pub id: String,
    pub name: String,
    pub alias: Option<String>,
    pub topic: Option<String>,
    pub is_dm: bool,
    pub dm_user_id: Option<String>,
    pub avatar_url: Option<String>,
    pub unread_count: u32,
}

pub struct MatrixEngine {
    client: Arc<RwLock<Option<Client>>>,
    sync_abort: Arc<Mutex<Option<tokio::task::JoinHandle<()>>>>,
}

impl MatrixEngine {
    pub fn new() -> Self {
        Self {
            client: Arc::new(RwLock::new(None)),
            sync_abort: Arc::new(Mutex::new(None)),
        }
    }
}

pub type ManagedMatrix = Arc<MatrixEngine>;

#[tauri::command]
pub fn matrix_test_server(homeserver_url: String) -> Result<serde_json::Value, String> {
    let clean_url = homeserver_url.trim_end_matches('/');
    let target = format!("{}/_matrix/client/versions", clean_url);

    let resp = ureq::get(&target)
        .call()
        .map_err(|e| format!("Homeserver connection error: {}", e))?;

    let json: serde_json::Value = resp
        .into_body()
        .read_json()
        .map_err(|e| format!("Failed to parse versions response: {}", e))?;

    Ok(json)
}

#[tauri::command]
pub async fn matrix_connect(
    app: AppHandle,
    state: tauri::State<'_, ManagedMatrix>,
    homeserver_url: String,
    user_id: String,
    access_token: String,
    default_room_id: Option<String>,
) -> Result<String, String> {
    let clean_url = homeserver_url.trim_end_matches('/');
    let client = Client::builder()
        .homeserver_url(clean_url)
        .build()
        .await
        .map_err(|e| format!("Failed to build Matrix client: {}", e))?;

    let parsed_user_id = <&UserId>::try_from(user_id.as_str())
        .map_err(|e| format!("Invalid user ID: {}", e))?
        .to_owned();

    let session_meta = matrix_sdk::SessionMeta {
        user_id: parsed_user_id,
        device_id: "MESH_DESKTOP".into(),
    };
    let session_tokens = SessionTokens {
        access_token: access_token.clone(),
        refresh_token: None,
    };
    let matrix_session = MatrixSession {
        meta: session_meta,
        tokens: session_tokens,
    };

    client
        .matrix_auth()
        .restore_session(matrix_session, RoomLoadSettings::default())
        .await
        .map_err(|e| format!("Failed to restore Matrix session: {}", e))?;

    // Store active client
    {
        let mut client_lock = state.client.write().await;
        *client_lock = Some(client.clone());
    }

    // Cancel any previous sync loop
    {
        let mut sync_lock = state.sync_abort.lock().await;
        if let Some(handle) = sync_lock.take() {
            handle.abort();
        }
    }

    // Start background sync listener
    let sync_client = client.clone();
    let app_clone = app.clone();
    let _default_room = default_room_id.clone();

    let join_handle = tokio::spawn(async move {
        // Register an event handler for sync timeline messages
        sync_client.add_event_handler(
            move |ev: OriginalSyncRoomMessageEvent, room: matrix_sdk::Room| {
                let app = app_clone.clone();
                async move {
                    let room_id_str = room.room_id().to_string();
                    let msg_content = match &ev.content.msgtype {
                        MessageType::Text(t) => t.body.clone(),
                        MessageType::Notice(n) => n.body.clone(),
                        MessageType::Emote(e) => format!("* {}", e.body),
                        _ => "[Media / Attachment]".to_string(),
                    };

                    let ts: u64 = ev.origin_server_ts.0.into();
                    let hours = (ts / 3600000) % 24;
                    let mins = (ts / 60000) % 60;
                    let formatted_time = format!("{:02}:{:02}", hours, mins);

                    let mut in_reply_to = None;
                    let mut thread_root_id = None;
                    let mut is_thread_reply = false;

                    if let Some(rel) = &ev.content.relates_to {
                        match rel {
                            Relation::Reply(reply) => {
                                in_reply_to = Some(reply.in_reply_to.event_id.to_string());
                            }
                            Relation::Thread(th) => {
                                thread_root_id = Some(th.event_id.to_string());
                                is_thread_reply = true;
                                if let Some(reply) = &th.in_reply_to {
                                    in_reply_to = Some(reply.event_id.to_string());
                                }
                            }
                            _ => {}
                        }
                    }

                    let room_name = room.display_name().await.ok().map(|d| d.to_string());
                    let sender_display_name = match room.get_member(&ev.sender).await {
                        Ok(Some(member)) => member.display_name().map(|d| d.to_string()),
                        _ => None,
                    };

                    let dto = MatrixMessageDto {
                        id: ev.event_id.to_string(),
                        room_id: room_id_str,
                        room_name,
                        sender: ev.sender.to_string(),
                        sender_display_name,
                        content: msg_content,
                        timestamp: ts,
                        formatted_time,
                        in_reply_to,
                        thread_root_id,
                        is_thread_reply,
                    };

                    let _ = app.emit("matrix:message", &dto);
                }
            },
        );

        let mut sync_settings = SyncSettings::default();
        loop {
            match sync_client.sync_once(sync_settings.clone()).await {
                Ok(response) => {
                    sync_settings = sync_settings.token(response.next_batch);
                }
                Err(err) => {
                    eprintln!("Matrix sync error: {:?}", err);
                    tokio::time::sleep(std::time::Duration::from_secs(3)).await;
                }
            }
        }
    });

    {
        let mut sync_lock = state.sync_abort.lock().await;
        *sync_lock = Some(join_handle);
    }

    Ok(format!("Connected and sync loop active for {}", user_id))
}

#[tauri::command]
pub async fn matrix_send_message(
    state: tauri::State<'_, ManagedMatrix>,
    room_id: String,
    content: String,
    thread_root_id: Option<String>,
) -> Result<String, String> {
    let client_guard = state.client.read().await;
    let client = client_guard
        .as_ref()
        .ok_or_else(|| "Matrix client is not connected. Call matrix_connect first.".to_string())?;

    let parsed_room_id = <&RoomId>::try_from(room_id.as_str())
        .map_err(|e| format!("Invalid room ID: {}", e))?;

    let room = client
        .get_room(parsed_room_id)
        .ok_or_else(|| format!("Room {} not found or not joined", room_id))?;

    let mut event_content = RoomMessageEventContent::text_plain(&content);

    if let Some(root_id) = thread_root_id {
        let parsed_event_id: OwnedEventId = root_id
            .as_str()
            .try_into()
            .map_err(|e| format!("Invalid thread root event ID: {}", e))?;

        event_content.relates_to = Some(Relation::Thread(Thread::plain(parsed_event_id.clone(), parsed_event_id)));
    }

    let resp = room
        .send(event_content)
        .await
        .map_err(|e| format!("Failed to send message: {}", e))?;

    Ok(resp.response.event_id.to_string())
}

#[tauri::command]
pub async fn matrix_get_joined_rooms(
    state: tauri::State<'_, ManagedMatrix>,
) -> Result<Vec<MatrixRoomDto>, String> {
    let client_guard = state.client.read().await;
    let client = client_guard
        .as_ref()
        .ok_or_else(|| "Matrix client is not connected.".to_string())?;

    let rooms = client.joined_rooms();
    let mut dtos = Vec::with_capacity(rooms.len());

    for room in rooms {
        let room_id = room.room_id().to_string();
        let name = room.display_name().await.ok().map(|d| d.to_string()).unwrap_or_else(|| room_id.clone());
        let alias = room.canonical_alias().map(|a| a.to_string());
        let topic = room.topic();
        let is_dm = room.is_direct().await.unwrap_or(false);
        let dm_user_id = if is_dm {
            room.direct_targets().into_iter().next().map(|u| u.to_string())
        } else {
            None
        };
        let unread_count = room.unread_notification_counts().notification_count as u32;

        dtos.push(MatrixRoomDto {
            id: room_id,
            name,
            alias,
            topic,
            is_dm,
            dm_user_id,
            avatar_url: None,
            unread_count,
        });
    }

    Ok(dtos)
}
