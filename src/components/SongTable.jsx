import React from "react";

export default function SongTable({ list, currentIndex, isPlaying, onPlay }) {
  return (
    <table className="songs-table">
      <thead>
        <tr>
          <th>#</th>
          <th>Title</th>
          <th>Album</th>
          <th><i className="fas fa-clock" /></th>
        </tr>
      </thead>
      <tbody>
        {list.map(({ song, index }, rowIdx) => {
          const isActive = index === currentIndex;
          return (
            <tr
              key={`${song.id}_${index}`}
              className={`song-row ${isActive ? "active-song" : ""}`}
              onClick={() => onPlay(index)}
            >
              <td className="song-num">
                <span className="num-text">
                  {isActive && isPlaying ? (
                    <span className="eq-bars">
                      <span className="eq-bar" />
                      <span className="eq-bar" />
                      <span className="eq-bar" />
                    </span>
                  ) : (
                    rowIdx + 1
                  )}
                </span>
                <span className="play-icon-cell">
                  <i className={`fas fa-${isActive && isPlaying ? "pause" : "play"}`} />
                </span>
              </td>
              <td>
                <div className="song-info">
                  <img src={song.cover} alt={song.title} className="song-cover" />
                  <div className="song-details">
                    <div className="title">{song.title}</div>
                    <div className="artist">{song.artist}</div>
                  </div>
                </div>
              </td>
              <td className="song-album">{song.album}</td>
              <td className="song-duration">{song.duration}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
